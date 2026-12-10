"""Windows 版 RobanStudio 后端：使用 paramiko 的跨平台 SSH 传输。

与 ``backend/server.py``（Linux/macOS，系统 OpenSSH + ControlMaster）的区别：
本入口改用 ``robot_ssh_win.py`` 的 paramiko 传输，纯 Python 实现，不依赖系统
``ssh``、Unix 套接字和 ``/tmp``，因此可以在 Windows 上原生运行；同时支持
密码登录与密钥登录。其余 HTTP 服务、编译、导入与 AI 逻辑完全复用
``server.py``。

运行（需先安装依赖）：

    pip install paramiko
    python backend/server_win.py

然后打开 http://127.0.0.1:8765/ ，在「机器人」里填写地址、用户名、端口和密码。
"""
from robot_ssh_win import RobotSSH
from server import run_server


if __name__ == "__main__":
    run_server(robot_factory=RobotSSH, description=__doc__)
