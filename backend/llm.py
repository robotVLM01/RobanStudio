"""Generate an editable program draft using an OpenAI-compatible Chat Completions API."""
import json
import os
import re
import socket
import ssl
import sys
import threading
from dataclasses import dataclass , field
from http.client import HTTPException
from pathlib import Path
from urllib.error import HTTPError , URLError
from urllib.parse import urlsplit
from urllib.request import HTTPRedirectHandler , HTTPSHandler , Request , build_opener


class GenerationError(Exception):
    def __init__(self , status , message):
        super().__init__(message)
        self.status = status


class NoRedirect(HTTPRedirectHandler):
    # Keep the authorization header scoped to the configured provider.
    def redirect_request(self , req , fp , code , msg , headers , newurl):
        return None


MAX_RESPONSE_BYTES = 512 * 1024
PROVIDER_TIMEOUT = 45
MACOS_CA_BUNDLE = Path("/etc/ssl/cert.pem")


def valid_text(value , limit):
    return isinstance(value , str) and 0 < len(value.strip()) and len(value) <= limit


def check_request(body):
    if not isinstance(body , dict):
        raise ValueError("请提供任务对象")
    program = body.get("target") == "program"
    context = {"target" , "modules" , "currentProgram"} if program else {"currentSource"}
    if (set(body) - {"description" , "actions" , "history"} - context
            or "actions" not in body or not valid_text(body.get("description") , 4000)):
        raise ValueError("请填写 1 至 4000 字的模块描述，并提供可用动作目录")
    if program:
        modules = body.get("modules")
        if not isinstance(modules , list) or len(modules) > 512:
            raise ValueError("请提供最多 512 个可用模块")
        seen = set()
        for item in modules:
            if (not isinstance(item , dict) or set(item) - {"id" , "name" , "kind" , "inputs" , "returnsValue" , "uses"}
                    or not valid_text(item.get("id") , 256) or not valid_text(item.get("name") , 256)
                    or item.get("kind") not in ("python" , "steps") or item["id"] in seen):
                raise ValueError("模块目录需要唯一 ID、名称和类型")
            seen.add(item["id"])
        if "currentProgram" in body and not isinstance(body["currentProgram"] , dict):
            raise ValueError("上一版流程必须是 JSON 对象")
        if len(json.dumps(body , ensure_ascii = False)) > 120000:
            raise ValueError("流程上下文过长，请精简模块目录或新建草稿")
    if "currentSource" in body and (not isinstance(body["currentSource"] , str) or len(body["currentSource"]) > 16000):
        raise ValueError("当前 Python 源码须为最多 16000 字的文本")
    history = body.get("history" , [])
    if (not isinstance(history , list) or len(history) > 4
            or any(not isinstance(turn , dict) or set(turn) != {"request"}
                   or not valid_text(turn["request"] , 1000) for turn in history)):
        raise ValueError("任务上下文最多包含 4 条历史要求，每条最多 1000 字")
    actions = body["actions"]
    if not isinstance(actions , list) or len(actions) > 512:
        raise ValueError("动作目录须为最多 512 项的列表")
    seen = set()
    for action in actions:
        if (not isinstance(action , dict) or set(action) != {"id" , "name"}
                or not valid_text(action["id"] , 256) or not valid_text(action["name"] , 256)
                or action["id"] in seen):
            raise ValueError("每个动作须具有唯一 ID 和名称，长度均不能超过 256 字")
        seen.add(action["id"])


def valid_base_url(base):
    try:
        url = urlsplit(base)
        local = url.hostname in ("127.0.0.1" , "localhost" , "::1")
        return bool(url.hostname and (url.scheme == "https" or local and url.scheme == "http")
                    and url.username is None and url.password is None and url.port != 0
                    and not any(c in base for c in ("?" , "#" , "\\"))
                    and base.isascii() and base.isprintable() and " " not in base)
    except ValueError:
        return False


def valid_key(key):
    return bool(key and key.isascii() and key.isprintable() and " " not in key)


@dataclass(frozen = True)
class Credentials:
    base: str
    model: str
    key: str = field(repr = False)


class ModelSettings:
    """One local Studio's in-memory override of its startup configuration."""

    def __init__(self):
        base = os.getenv("ROBAN_LLM_BASE_URL" , "https://api.openai.com/v1").strip().rstrip("/")
        model = os.getenv("ROBAN_LLM_MODEL" , "").strip()
        key = os.getenv("ROBAN_LLM_API_KEY" , "").strip()
        self._source = "environment" if model or key or os.getenv("ROBAN_LLM_BASE_URL") else "none"
        # An invalid environment URL may contain userinfo or a token in the
        # query. Hide it, and never reuse its associated key at a new endpoint.
        safe_base = base if valid_base_url(base) else ""
        self._environment = Credentials(safe_base , model , key if safe_base and valid_key(key) else "")
        self._page = None
        self._lock = threading.Lock()

    def _summary(self):
        current = self._page or self._environment
        return {"baseUrl": current.base , "model": current.model , "hasKey": bool(current.key) ,
                "source": "page" if self._page else self._source}

    def status(self):
        with self._lock:
            return self._summary()

    def update(self , body):
        if not isinstance(body , dict):
            raise ValueError("模型设置须为 JSON 对象")
        with self._lock:
            if set(body) == {"reset"} and body["reset"] is True:
                self._page = None
            else:
                if set(body) != {"baseUrl" , "model" , "apiKey"} or not all(isinstance(v , str) for v in body.values()):
                    raise ValueError("请填写 API 基址、模型名称和 API Key")
                base = body["baseUrl"].strip().rstrip("/")
                model = body["model"].strip()
                key = body["apiKey"].strip()
                if not valid_base_url(base):
                    raise ValueError("请输入 HTTPS API 基址或本机 HTTP 地址，去掉用户信息、查询参数和片段")
                if not model or not model.isprintable():
                    raise ValueError("请输入模型名称")
                if not key:
                    current = self._page or self._environment
                    if current.base != base or not current.key:
                        raise ValueError("请为此 API 基址输入 API Key")
                    key = current.key
                if not valid_key(key):
                    raise ValueError("API Key 需要可打印的 ASCII 字符，且不能包含空格")
                self._page = Credentials(base , model , key)
            return self._summary()

    def configuration(self):
        with self._lock:
            current = self._page or self._environment
        if not current.base or not current.key or not current.model:
            raise GenerationError(503 , "请打开模型设置，填写 API 基址、模型名称和 API Key")
        return current.base + "/chat/completions" , current.key , current.model


def provider_tls_context():
    context = ssl.create_default_context()
    # Some python.org macOS installs do not point OpenSSL at the system CA
    # bundle. A configured CA directory can load roots lazily during TLS.
    if (sys.platform == "darwin" and "SSL_CERT_FILE" not in os.environ
            and "SSL_CERT_DIR" not in os.environ and not context.cert_store_stats()["x509_ca"]
            and not ssl.get_default_verify_paths().capath and MACOS_CA_BUNDLE.is_file()):
        context.load_verify_locations(cafile = str(MACOS_CA_BUNDLE))
    context.set_alpn_protocols(["http/1.1"])
    return context


def provider_reply(url , key , payload):
    data = json.dumps(payload , ensure_ascii = False).encode("utf-8")
    try:
        request = Request(url , data = data , headers = {"Authorization": "Bearer " + key ,
                                                         "Content-Type": "application/json"})
        handlers = [NoRedirect()]
        if request.type == "https":
            handlers.append(HTTPSHandler(context = provider_tls_context()))
        with build_opener(*handlers).open(request , timeout = PROVIDER_TIMEOUT) as reply:
            raw = reply.read(MAX_RESPONSE_BYTES + 1)
    except HTTPError as error:
        error.close()
        hint = {
            400: "请核对模型 ID 以及服务是否支持 Chat Completions" ,
            401: "身份验证失败，请检查此供应商的 API Key" ,
            402: "请检查供应商账户余额或付费状态" ,
            403: "访问被拒绝，请检查账户权限和模型授权" ,
            404: "请核对 API 基址、模型 ID 和模型访问权限" ,
            429: "请检查请求频率和账户配额" ,
        }.get(error.code , "请检查供应商服务状态和 API 基址")
        raise GenerationError(502 , f"模型服务返回 HTTP {error.code}，{hint}") from None
    except (OSError , HTTPException , ValueError) as error:
        reason = error.reason if isinstance(error , URLError) else error
        if isinstance(reason , ssl.SSLCertVerificationError):
            raise GenerationError(502 , "无法验证模型服务的 HTTPS 证书，请检查证书链和本机受信任的 CA 配置") from None
        if isinstance(reason , ssl.SSLError):
            raise GenerationError(502 , "与模型服务的 TLS 连接失败，请检查服务地址和 HTTPS 代理配置") from None
        if isinstance(reason , socket.gaierror):
            raise GenerationError(502 , "DNS 解析失败，请检查模型服务或代理的主机名和本机 DNS") from None
        if isinstance(reason , TimeoutError):
            raise GenerationError(504 , f"等待模型服务连接或响应超时（{PROVIDER_TIMEOUT} 秒），请检查网络或稍后重试") from None
        raise GenerationError(502 , "无法与模型服务通信，请检查供应商地址、本机网络和代理设置") from None
    if len(raw) > MAX_RESPONSE_BYTES:
        raise GenerationError(502 , "模型响应过长，请缩短描述")
    try:
        result = json.loads(raw)
        choice = result["choices"][0]
        if choice.get("finish_reason") not in (None , "stop"):
            raise ValueError("incomplete response")
        message = choice["message"]["content"]
        if not isinstance(message , str):
            raise ValueError("missing text")
        return message
    except (AttributeError , KeyError , IndexError , TypeError , ValueError , RecursionError):
        raise GenerationError(502 , "模型服务未返回完整回复，请稍后重试或缩短任务描述") from None


def checked_draft(text , body , validate):
    lines = text.strip().splitlines()
    if len(lines) >= 3 and lines[0].lower() in ("```" , "```json") and lines[-1] == "```":
        text = "\n".join(lines[1:-1])
    try:
        draft = json.loads(text)
    except (ValueError , RecursionError):
        raise ValueError("请返回完整 JSON 草稿对象") from None
    if isinstance(draft , dict) and set(draft) == {"unsupported"} and valid_text(draft["unsupported"] , 240):
        raise GenerationError(422 , "模型报告缺少所需能力：" + draft["unsupported"].strip())
    actions = body["actions"]
    if body.get("target") == "program":
        return validate({"program": draft , "actions": actions , "modules": body["modules"]})
    if (not isinstance(draft , dict) or set(draft) - {"kind" , "name" , "source"}
            or draft.get("kind") != "python" or not valid_text(draft.get("source") , 16000)):
        raise ValueError("草稿须包含 kind=python 和完整 Python 源码（最多 16000 字）")
    metadata = validate({"source": draft["source"] , "actions": actions})
    if {"ball_visible" , "wait_for_ball"}.intersection(metadata["uses"]):
        raise ValueError("请用 ROS 图像、CvBridge 和 OpenCV 在源码中实现感知逻辑，移除旧的识球快捷方法")
    entrypoint = metadata["entrypoint"]
    if not body.get("currentSource" , "").strip() and (entrypoint == "run" or not re.fullmatch(r"[a-z][a-z0-9]*(?:_[a-z0-9]+)*" , entrypoint)):
        raise ValueError("请将入口函数改为能概括这段代码行为的英文 snake_case 名称，并更新源码中对它的引用")
    return {"kind": "python" , "source": draft["source"] , "name": entrypoint , **metadata}


def generate_module(body , settings , validate , reference , progress = None):
    def step(phase , state , message , attempt = None):
        if progress is not None:
            event = {"type": "step" , "phase": phase , "state": state , "message": message}
            if attempt is not None:
                event["attempt"] = attempt
            progress(event)

    step("context" , "running" , "读取任务和工作台支持的机器人接口")
    check_request(body)
    url , key , model = settings.configuration()
    authoring = reference()
    prompt = {**body , **authoring["reference"]}
    context = f"已读取 {len(body['actions'])} 个可用动作"
    system = authoring["systemPrompt"]
    program = body.get("target") == "program"
    if program:
        context += f"和 {len(body['modules'])} 个可用模块"
        system += "\n" + authoring["programPrompt"]
    if body.get("currentSource"):
        context += "和待修改的源码"
    if body.get("history"):
        context += f"，沿用 {len(body['history'])} 条历史要求"
    step("context" , "done" , context)
    messages = [{"role": "system" , "content": system} ,
                {"role": "user" , "content": json.dumps(prompt , ensure_ascii = False)}]
    for attempt in (1 , 2):
        phase = "generate" if attempt == 1 else "repair"
        step(phase , "running" , f"等待 {model} 生成草稿" if attempt == 1 else f"已将校验反馈提交给 {model} 修订" , attempt)
        text = provider_reply(url , key , {"model": model , "messages": messages})
        step(phase , "done" , f"已收到 {model} 的回复" , attempt)
        step("validate" , "running" , "检查积木、依赖和 Python 源码" if program else "检查源码格式、入口函数和动作依赖" , attempt)
        try:
            draft = checked_draft(text , body , validate)
        except ValueError as error:
            step("validate" , "error" , str(error)[:320] , attempt)
            if attempt == 2:
                raise GenerationError(422 , "AI 修订后的草稿仍未通过校验：" + str(error)[:320]) from None
            messages.extend([
                {"role": "assistant" , "content": text[:24000]} ,
                {"role": "user" , "content": json.dumps({
                    "validationError": str(error)[:320] , "instruction": "请修复错误，重新返回完整的草稿 JSON。"
                } , ensure_ascii = False)} ,
            ])
        else:
            if program:
                summary = f"{len(draft['steps'])} 个画布步骤，新增 {len(draft['modules'])} 个模块"
            else:
                summary = f"入口 {draft['entrypoint']}，引用 {len(draft['actionIds'])} 个动作"
                if draft["uses"]:
                    summary += "，调用 " + "、".join("robot." + method for method in draft["uses"])
            step("validate" , "done" , summary , attempt)
            return draft
