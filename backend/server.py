"""Local RobanStudio editor and SSH bridge. Run python backend/server.py from the repository root."""
import argparse
import json
import mimetypes
import os
import subprocess
import sys
import threading
from functools import lru_cache
from http.server import BaseHTTPRequestHandler , ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlsplit

from import_action import describe_course_group , extract_course_action
from llm import GenerationError , ModelSettings , generate_module
from robot_common import target_fields
from robot_ssh import RobotSSH


BACKEND = Path(__file__).resolve().parent
FRONTEND = BACKEND.parent / "frontend"
PICKUP_PROJECT = BACKEND.parent / "examples" / "pick-place" / "取物" / "完整取物示范.roban.json"
STATIC = frozenset(("index.html" , "core.js" , "python-guard.js" , "python-robot.js" , "studio.js" , "actions.js" , "graph.js" ,
                    "presets.js" , "course-data.js" , "course-examples.js" , "course-sources.js" , "course-groups.js" , "robot-panel.js" , "studio.css" , "graph.css" ,
                    "actions.css" , "robot-panel.css" , "modules.js" , "modules.css" , "fields.css" ,
                    "motion-cover.webp" , "program.js" , "controls.js" , "model.js" , "agent.js" , "agent.css" , "examples.js" ,
                    "project-session.js" , "flow.js" , "flow-card.js"))
MAX_PROJECT_BYTES = 4 * 1024 * 1024
ACTIVE = {"connecting" , "uploading" , "running" , "stopping" , "unknown"}


class Conflict(Exception):
    pass


def run_compiler(script , data , *args):
    try:
        result = subprocess.run(
            ["node" , str(BACKEND / script) , *args] , input = json.dumps(data , allow_nan = False) ,
            capture_output = True , text = True , encoding = "utf-8" , timeout = 15 ,
            env = {**os.environ , "ROBAN_STUDIO_PYTHON": os.environ.get("ROBAN_STUDIO_PYTHON") or sys.executable})
    except FileNotFoundError:
        raise RuntimeError("本机未找到 Node.js。请安装 Node.js 并确认 node 在 PATH 中") from None
    except subprocess.TimeoutExpired:
        raise ValueError("代码检查超时") from None
    if result.returncode:
        raise ValueError(result.stderr.strip() or "工程编译失败")
    return json.loads(result.stdout)


def compile_run(project):
    return run_compiler("compile-run.cjs" , project)


def validate_module(body):
    if set(body) == {"program" , "actions" , "modules"}:
        return run_compiler("check-python.cjs" , body , "--program")
    if set(body) != {"source" , "actions"}:
        raise ValueError("请提供 MyBlock 源码和动作目录")
    source , actions = body["source"] , body["actions"]
    if not isinstance(source , str) or not source.strip() or len(source) > 16000:
        raise ValueError("MyBlock 源码长度须为 1 至 16000 字")
    if not isinstance(actions , list):
        raise ValueError("动作目录必须是列表")
    available = set()
    for action in actions:
        if (not isinstance(action , dict) or set(action) != {"id" , "name"}
                or not all(isinstance(v , str) and v.strip() for v in action.values())):
            raise ValueError("动作目录中的每项都需要 ID 和名称")
        if action["id"] in available:
            raise ValueError("动作目录包含重复 ID")
        available.add(action["id"])
    metadata = run_compiler("check-python.cjs" , source)
    missing = [key for key in metadata["actionIds"] if key not in available]
    if missing:
        raise ValueError("未找到动作 ID：" + "、".join(missing) + "。请从当前动作目录复制 ID。")
    return metadata


@lru_cache(maxsize = 1)
def authoring_reference():
    return run_compiler("check-python.cjs" , None , "--authoring")


class Studio:
    def __init__(self , target = None , robot_factory = RobotSSH):
        self.model_settings = ModelSettings()
        self.locked = target is not None
        self.factory = robot_factory
        self.target = (target , self.factory(*target)) if target else (None , None)
        self.operation = threading.Lock()

    def status(self):
        target , robot = self.target
        host , user , port = target or ("" , "" , 22)
        state = robot.status() if robot else dict(connected = False , state = "idle" , nodeId = None , message = "")
        name = ("[" + host + "]") if ":" in host else host
        return {**state , "host": host , "user": user , "port": port ,
                "target": ("%s@%s:%s" % (user , name , port)) if target else "" ,
                "configured": bool(target) , "targetLocked": self.locked ,
                "runId": state.get("jobId") , "projectHash": state.get("projectHash")}

    def command(self , action , body):
        if not self.operation.acquire(blocking = False):
            raise Conflict("上一个连接或任务操作仍在进行，请稍后再试")
        try:
            target , robot = self.target
            if action == "connect":
                if body:
                    required = {"host" , "user" , "port"}
                    if not required.issubset(body) or not set(body) <= required | {"password"}:
                        raise ValueError("连接需要机器人地址、用户名、SSH 端口，可选密码")
                    password = body.get("password") or None
                    if password is not None and not isinstance(password , str):
                        raise ValueError("密码必须是字符串")
                    new_target = target_fields(body["host"] , body["user"] , body["port"])
                    same_target = new_target == target
                    same_password = robot is not None and password == getattr(robot , "password" , None)
                    if not (same_target and same_password):
                        if not same_target and self.locked:
                            raise Conflict("启动参数已指定目标机器人")
                        if robot and robot.status()["state"] in ACTIVE:
                            raise Conflict("请先在当前机器人上确认任务已结束")
                        new_robot = self.factory(*new_target , password = password)
                        if robot:
                            robot.close()
                        self.target = new_target , new_robot
                        robot = new_robot
                if not robot:
                    raise ValueError("请填写机器人地址与 SSH 用户名")
                robot.connect()
            elif action == "run":
                if set(body) != {"project"}:
                    raise ValueError("运行需要一个 RobanStudio 工程")
                if not robot or not robot.status()["connected"]:
                    raise Conflict("请先连接机器人")
                if robot.status()["state"] in ACTIVE:
                    raise Conflict("当前任务尚未结束")
                program = compile_run(body["project"])
                robot.run(program["code"] , program["nodeIds"] , program["projectHash"])
            elif action == "stop":
                if set(body) - {"runId"}:
                    raise ValueError("停止请求参数无效")
                if not robot or not robot.status().get("jobId"):
                    raise Conflict("没有可停止的任务")
                job_id = robot.status()["jobId"]
                if "runId" in body and body["runId"] != job_id:
                    raise Conflict("任务已变更，请刷新状态后再停止")
                robot.stop(job_id)
            return self.status()
        finally:
            self.operation.release()

    def close(self):
        _ , robot = self.target
        if robot:
            robot.close()


class Handler(BaseHTTPRequestHandler):
    def reply(self , status , data , mime):
        self.send_response(status)
        self.send_header("Content-Type" , mime)
        self.send_header("Content-Length" , str(len(data)))
        self.send_header("Cache-Control" , "no-store")
        self.send_header("X-Content-Type-Options" , "nosniff")
        self.send_header("X-Frame-Options" , "DENY")
        self.end_headers()
        try:
            self.wfile.write(data)
        except (BrokenPipeError , ConnectionResetError):
            pass

    def json_reply(self , status , body):
        self.reply(status , json.dumps(body).encode("utf-8") , "application/json; charset=utf-8")

    def stream_module(self , body):
        self.send_response(200)
        self.send_header("Content-Type" , "application/x-ndjson; charset=utf-8")
        self.send_header("Cache-Control" , "no-store")
        self.send_header("X-Content-Type-Options" , "nosniff")
        self.send_header("X-Frame-Options" , "DENY")
        self.send_header("Connection" , "close")
        self.end_headers()
        self.close_connection = True

        def send(event):
            line = json.dumps(event , ensure_ascii = False) + "\n"
            self.wfile.write(line.encode("utf-8"))
            self.wfile.flush()

        try:
            draft = generate_module(body , self.server.studio.model_settings , validate_module , authoring_reference , send)
        except (BrokenPipeError , ConnectionResetError):
            return
        except (GenerationError , ValueError , RecursionError , RuntimeError , OSError) as error:
            final = {"type": "error" , "message": str(error)}
        else:
            final = {"type": "result" , "draft": draft}
        try:
            send(final)
        except (BrokenPipeError , ConnectionResetError):
            pass

    def local_request(self , writing = False):
        port = self.server.server_port
        hosts = {f"127.0.0.1:{port}" , f"localhost:{port}"}
        if port == 80:
            hosts.update(("127.0.0.1" , "localhost"))
        host = self.headers.get("Host" , "")
        if host not in hosts or (writing and self.headers.get("Origin") != "http://" + host):
            self.json_reply(403 , {"error": "请在本机服务页面操作机器人"})
            return False
        return True

    def do_GET(self):
        if not self.local_request():
            return
        path = urlsplit(self.path).path
        if path == "/api/status":
            self.json_reply(200 , self.server.studio.status())
        elif path == "/api/model-settings":
            self.json_reply(200 , self.server.studio.model_settings.status())
        elif path == "/api/builtin-projects/pickup":
            try:
                source = PICKUP_PROJECT.read_bytes()
                if len(source) > MAX_PROJECT_BYTES:
                    raise ValueError("工程文件超过 4 MiB")
                project = json.loads(source.decode("utf-8-sig"))
                if not isinstance(project , dict):
                    raise ValueError("工程文件必须是 JSON 对象")
            except FileNotFoundError:
                self.json_reply(404 , {"error": "未找到内置取物工程，请完整下载 examples/pick-place/取物 文件夹"})
            except (OSError , UnicodeError , ValueError) as error:
                self.json_reply(422 , {"error": "内置取物工程读取失败：" + str(error)})
            else:
                self.json_reply(200 , project)
        elif path == "/" or path[1:] in STATIC:
            name = "index.html" if path == "/" else path[1:]
            self.reply(200 , (FRONTEND / name).read_bytes() ,
                       (mimetypes.guess_type(name)[0] or "application/octet-stream") + "; charset=utf-8")
        else:
            self.json_reply(404 , {"error": "没有这个资源"})

    def do_POST(self):
        if not self.local_request(writing = True):
            return
        if self.path not in {"/api/connect" , "/api/run" , "/api/stop" , "/api/import-action" ,
                             "/api/modules/validate" , "/api/modules/generate" , "/api/modules/generate/stream" ,
                             "/api/model-settings"}:
            self.json_reply(404 , {"error": "没有这个操作"})
            return
        if self.headers.get_content_type() != "application/json":
            self.json_reply(415 , {"error": "请求必须使用 JSON"})
            return
        try:
            length = int(self.headers.get("Content-Length" , "-1"))
            if not 0 <= length <= MAX_PROJECT_BYTES:
                self.json_reply(413 , {"error": "请求需要指定长度，且不能超过 4 MiB"})
                return
            body = json.loads(self.rfile.read(length).decode("utf-8"))
            if not isinstance(body , dict):
                raise ValueError("请求必须是 JSON 对象")
            if self.path == "/api/modules/validate":
                status = validate_module(body)
            elif self.path == "/api/modules/generate/stream":
                self.stream_module(body)
                return
            elif self.path == "/api/model-settings":
                status = self.server.studio.model_settings.update(body)
            elif self.path == "/api/modules/generate":
                status = generate_module(body , self.server.studio.model_settings , validate_module , authoring_reference)
            elif self.path == "/api/import-action":
                if set(body) == {"source" , "filename"}:
                    status = describe_course_group(body["source"] , body["filename"])
                elif set(body) == {"source"}:
                    status = extract_course_action(body["source"])
                else:
                    raise ValueError("请选择包含动作步骤的 Python 文件")

            else:
                status = self.server.studio.command(self.path.split("/")[-1] , body)
        except GenerationError as error:
            self.json_reply(error.status , {"error": str(error)})
        except (ValueError , RecursionError) as error:
            self.json_reply(400 , {"error": str(error)})
        except Conflict as error:
            self.json_reply(409 , {"error": str(error)})
        except (RuntimeError , OSError) as error:
            self.json_reply(502 , {"error": str(error)})
        else:
            self.json_reply(200 , status)

    def log_request(self , code = "-" , size = "-"):
        if self.path != "/api/status":
            super().log_request(code , size)


def main():
    parser = argparse.ArgumentParser(description = __doc__)
    parser.add_argument("--port" , type = int , default = 8765 , help = "本机网页端口")
    parser.add_argument("--robot" , help = "固定目标机器人的地址")
    parser.add_argument("--user" , help = "固定目标的 SSH 用户名")
    parser.add_argument("--ssh-port" , type = int , default = 22)
    args = parser.parse_args()
    target = None
    if args.robot or args.user:
        try:
            target = target_fields(args.robot , args.user , args.ssh_port)
        except ValueError as error:
            parser.error(str(error))
    with ThreadingHTTPServer(("127.0.0.1" , args.port) , Handler) as server:
        server.studio = Studio(target)
        print(f"RobanStudio  http://127.0.0.1:{server.server_port}" , flush = True)
        try:
            server.serve_forever()
        except KeyboardInterrupt:
            pass
        finally:
            server.studio.close()


if __name__ == "__main__":
    main()
