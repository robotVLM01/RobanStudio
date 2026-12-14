# ROB-1 集成候选验收

三个子任务补丁已从各任务 merge-patch 文档读取，patch -p1 试应用和正式应用均成功，无冲突。ROB-2补丁修复静态解析作用域并增加真实动作导入回归；ROB-3增加四类积木库、重复模块与ROS Bool条件模块；ROB-4修复模型设置非对象输入校验。

在源码根目录用 Python 3.8+ 运行 `python backend/server.py`，浏览器打开 http://127.0.0.1:8765/。本机编译需要 Node.js 18+，连接机器人时用 `python -m pip install paramiko` 安装 SSH 依赖。
示例：examples/student-flow.roban.json 为举手→等待1秒→手写源码模块（并非真实模型生成）；examples/imported-nod.roban.json 为真实点头。随附同名Python。

验证分层：
1. 当前合并工作树：Node15项中14项通过，1项调用Python时因xcode-select环境不可用未完成。四个动作的模拟DOM预览确认/取消、工程往返、引用及导出坐标通过；重复/条件及SSH共享编译通过；两个示例与随附Python一致。
2. 用户提供的宿主机独立试合并：Python37/37、Node15/15，零跳过。该结果不是本会话执行结果。
3. 浏览器：尚待用户随后补充真实点击验收证据。Node模拟DOM不等于真实浏览器。
4. 模拟模型端点：尚待随后补充证据；不等于真实模型。
5. 真实模型API：尚未验证中文生成/修订的真实响应、错误和凭据设置全流程。
6. 物理机器人：尚未验证SSH连接、ROS执行、运动效果、输出报错、停止及重连。

五项功能：模块库/动作组已实现并有编译回归；真实节点导入已静态解析及模拟界面回归；AI封装接口和密钥内存保存已审查，真实调用待验；SSH与导出共用编译路径，SSH实机待验；独立Python导出及坐标一致性通过，机器人执行待验。附件原始ROS脚本从未执行。

流程限制：repeat和if_bool用于主流程，循环体/分支引用已有模块，不支持模块内部嵌套调用；Bool条件读取下一条std_msgs/Bool，超时停止程序。

完整源码包包含frontend、backend、tests（含中文真实fixtures）、examples、README与本文件，UTF-8文件名。当前为集成候选，未将浏览器、模拟模型或实机未验证项记为通过。
