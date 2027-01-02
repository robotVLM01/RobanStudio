# RobanStudio GitHub 逐文件上传清单

队友先获取完整的 RobanStudio 仓库，再合入下表文件；其余原有文件保持原路径。上传目标为 [robotVLM01/RobanStudio](https://github.com/robotVLM01/RobanStudio)。本清单依据本地 Git 工作树整理，未比较远端最新版本，未提交或推送。

## 目录安排

```text
RobanStudio/
├── frontend/                         网页与共享编译器，保留原位置
├── backend/                          本机服务与SSH执行，保留原位置
├── tests/                            原有及新增回归，保留fixtures
├── examples/
│   ├── imported-nod.*                原有示例，保留
│   ├── student-flow.*                原有示例，保留
│   └── pick-place/
│       └── 取物/
│           ├── 完整取物示范.roban.json
│           ├── 红球与红方块左右判断.roban.json
│           ├── 左臂取物.roban.json
│           ├── 右臂取物.roban.json
│           ├── 左臂取物后操作.roban.json
│           └── 右臂取物后操作.roban.json
├── tools/robot/
│   ├── bodyhub_recover.py
│   └── bodyhub_fsm_patch.py
├── docs/
│   ├── 任务失败后恢复_操作说明.md
│   ├── 取物目录与网页入口审查.md
│   └── GitHub_逐文件上传清单.md
├── README.md
└── .gitignore
```

原工作区外的「工程」「验收工具」已清理；六个关键动作工程改名归入仓库内的「取物」目录。两个恢复脚本及其说明迁入上述位置，以保留已有任务恢复能力。旧相机探测、取色器、独立调试与只等待 JSON 不再纳入项目。纯视觉校准测试直接从保留工程提取两个检测模块，构造只等待的测试流程。

最终采用上述精简目录，不再创建旧方案中的 `examples/pick-place/关键动作合集/`、`examples/pick-place/验收/` 和 `tools/acceptance/`。上传时保持相对路径，特别是 `backend/server.py` 与完整示范 JSON 必须一起更新；更新后重启本机服务并刷新网页。

通过本机服务打开网页，在「资源库 → 模块 → 取物」选择完整示范。页面从固定只读接口读取磁盘上的 `examples/pick-place/取物/完整取物示范.roban.json`，校验后构建积木、切换工程，可撤销；不会自动运行。直接打开静态网页时，通过工程菜单手工导入该 JSON。完整示范内嵌的动作与其他五个 JSON 各自独立保存，修改后需显式同步。

## 逐文件范围

### 更新现有文件

| 文件 | 内容 |
| --- | --- |
| [.gitignore](../.gitignore) | 排除本机凭据、缓存及复制的机器人运行目录 |
| [README.md](../README.md) | 启动、模块入口、取物目录、视觉和任务恢复说明 |
| [backend/robot_common.py](../backend/robot_common.py) | 机器人任务监督、ROS启动兼容与完整运行记录 |
| [backend/robot_ssh.py](../backend/robot_ssh.py) | SSH连接、任务状态与失败处理 |
| [backend/server.py](../backend/server.py) | 读取仓库内完整取物工程的固定接口及本机服务 |
| [examples/imported-nod.py](../examples/imported-nod.py) | 与当前编译器保持一致的原有Python导出示例 |
| [examples/student-flow.py](../examples/student-flow.py) | 与当前编译器保持一致的原有Python导出示例 |
| [frontend/agent.js](../frontend/agent.js) | 配套积木界面、模块编辑、校验或运行状态改进 |
| [frontend/controls.js](../frontend/controls.js) | 配套积木界面、模块编辑、校验或运行状态改进 |
| [frontend/core.js](../frontend/core.js) | 积木校验、Python编译及运动失败清理 |
| [frontend/course-groups.js](../frontend/course-groups.js) | 课程动作与取放任务动作分组 |
| [frontend/course-sources.js](../frontend/course-sources.js) | 播报、后退等内置课程实现 |
| [frontend/examples.js](../frontend/examples.js) | 视觉验收等内置流程及判断模块 |
| [frontend/flow-card.js](../frontend/flow-card.js) | 配套积木界面、模块编辑、校验或运行状态改进 |
| [frontend/flow.js](../frontend/flow.js) | 配套积木界面、模块编辑、校验或运行状态改进 |
| [frontend/graph.css](../frontend/graph.css) | 配套积木界面、模块编辑、校验或运行状态改进 |
| [frontend/graph.js](../frontend/graph.js) | 配套积木界面、模块编辑、校验或运行状态改进 |
| [frontend/index.html](../frontend/index.html) | 配套积木界面、模块编辑、校验或运行状态改进 |
| [frontend/modules.js](../frontend/modules.js) | 配套积木界面、模块编辑、校验或运行状态改进 |
| [frontend/program.js](../frontend/program.js) | 配套积木界面、模块编辑、校验或运行状态改进 |
| [frontend/python-guard.js](../frontend/python-guard.js) | 配套积木界面、模块编辑、校验或运行状态改进 |
| [frontend/robot-panel.css](../frontend/robot-panel.css) | 配套积木界面、模块编辑、校验或运行状态改进 |
| [frontend/robot-panel.js](../frontend/robot-panel.js) | 配套积木界面、模块编辑、校验或运行状态改进 |
| [frontend/studio.css](../frontend/studio.css) | 网页布局、画布全屏及配套交互样式 |
| [frontend/studio.js](../frontend/studio.js) | 模块栏取物入口、工程加载、积木编辑和画布全屏 |
| [tests/studio_canvas.js](../tests/studio_canvas.js) | 浏览器交互回归 |
| [tests/test_flow.cjs](../tests/test_flow.cjs) | 对应积木、编译、视觉或执行机制的离线回归 |
| [tests/test_program.cjs](../tests/test_program.cjs) | 对应积木、编译、视觉或执行机制的离线回归 |

### 新增文件

| 文件 | 内容 |
| --- | --- |
| [docs/GitHub_逐文件上传清单.md](../docs/GitHub_逐文件上传清单.md) | 本次提交范围、目录、依赖与上传检查 |
| [docs/任务失败后恢复_操作说明.md](../docs/任务失败后恢复_操作说明.md) | 任务失败、BodyHub恢复与已知底层缺陷修补步骤 |
| [docs/取物目录与网页入口审查.md](../docs/取物目录与网页入口审查.md) | 配套使用或结构审查说明 |
| [examples/pick-place/取物/右臂取物.roban.json](../examples/pick-place/取物/右臂取物.roban.json) | 保留的取物工程；动作、参数和视觉模块随JSON保存 |
| [examples/pick-place/取物/右臂取物后操作.roban.json](../examples/pick-place/取物/右臂取物后操作.roban.json) | 保留的取物工程；动作、参数和视觉模块随JSON保存 |
| [examples/pick-place/取物/完整取物示范.roban.json](../examples/pick-place/取物/完整取物示范.roban.json) | 保留的取物工程；动作、参数和视觉模块随JSON保存 |
| [examples/pick-place/取物/左臂取物.roban.json](../examples/pick-place/取物/左臂取物.roban.json) | 保留的取物工程；动作、参数和视觉模块随JSON保存 |
| [examples/pick-place/取物/左臂取物后操作.roban.json](../examples/pick-place/取物/左臂取物后操作.roban.json) | 保留的取物工程；动作、参数和视觉模块随JSON保存 |
| [examples/pick-place/取物/红球与红方块左右判断.roban.json](../examples/pick-place/取物/红球与红方块左右判断.roban.json) | 保留的取物工程；动作、参数和视觉模块随JSON保存 |
| [tests/fixtures/red_cube_ball_camera_screenshot.md](../tests/fixtures/red_cube_ball_camera_screenshot.md) | 相机测试素材来源与验证边界 |
| [tests/fixtures/red_cube_ball_camera_screenshot.png](../tests/fixtures/red_cube_ball_camera_screenshot.png) | 校准视觉回归所需的相机画面裁剪 |
| [tests/studio_actions.js](../tests/studio_actions.js) | 浏览器交互回归 |
| [tests/studio_body_lean.js](../tests/studio_body_lean.js) | 浏览器交互回归 |
| [tests/studio_grasp_prepare.js](../tests/studio_grasp_prepare.js) | 浏览器交互回归 |
| [tests/studio_knee_bend.js](../tests/studio_knee_bend.js) | 浏览器交互回归 |
| [tests/studio_red_shapes.js](../tests/studio_red_shapes.js) | 浏览器交互回归 |
| [tests/studio_robot_logging.js](../tests/studio_robot_logging.js) | 浏览器交互回归 |
| [tests/studio_task_motion.js](../tests/studio_task_motion.js) | 浏览器交互回归 |
| [tests/studio_turn_left.js](../tests/studio_turn_left.js) | 浏览器交互回归 |
| [tests/studio_walk_distance.js](../tests/studio_walk_distance.js) | 浏览器交互回归 |
| [tests/test_body_lean.cjs](../tests/test_body_lean.cjs) | 对应积木、编译、视觉或执行机制的离线回归 |
| [tests/test_body_lean_scope.cjs](../tests/test_body_lean_scope.cjs) | 对应积木、编译、视觉或执行机制的离线回归 |
| [tests/test_bodyhub_fsm_patch.py](../tests/test_bodyhub_fsm_patch.py) | 对应积木、编译、视觉或执行机制的离线回归 |
| [tests/test_bodyhub_recover.py](../tests/test_bodyhub_recover.py) | 对应积木、编译、视觉或执行机制的离线回归 |
| [tests/test_bodyhub_recovery.cjs](../tests/test_bodyhub_recovery.cjs) | 对应积木、编译、视觉或执行机制的离线回归 |
| [tests/test_builtin_project_route.py](../tests/test_builtin_project_route.py) | 取物工程读取接口、错误与路径边界回归 |
| [tests/test_calibrated_red_shapes.py](../tests/test_calibrated_red_shapes.py) | 从保留工程读取视觉模块并离线校验校准值和四分支 |
| [tests/test_cv_bridge_compat.py](../tests/test_cv_bridge_compat.py) | 对应积木、编译、视觉或执行机制的离线回归 |
| [tests/test_execution_trace.py](../tests/test_execution_trace.py) | 对应积木、编译、视觉或执行机制的离线回归 |
| [tests/test_flow_card.cjs](../tests/test_flow_card.cjs) | 对应积木、编译、视觉或执行机制的离线回归 |
| [tests/test_grasp_prepare.cjs](../tests/test_grasp_prepare.cjs) | 对应积木、编译、视觉或执行机制的离线回归 |
| [tests/test_knee_bend.cjs](../tests/test_knee_bend.cjs) | 对应积木、编译、视觉或执行机制的离线回归 |
| [tests/test_lean_module_editor.cjs](../tests/test_lean_module_editor.cjs) | 对应积木、编译、视觉或执行机制的离线回归 |
| [tests/test_pickup_library.cjs](../tests/test_pickup_library.cjs) | 模块入口加载、整图切换与编辑保护回归 |
| [tests/test_red_shapes.py](../tests/test_red_shapes.py) | 对应积木、编译、视觉或执行机制的离线回归 |
| [tests/test_robot_logging.py](../tests/test_robot_logging.py) | 对应积木、编译、视觉或执行机制的离线回归 |
| [tests/test_robot_panel.cjs](../tests/test_robot_panel.cjs) | 对应积木、编译、视觉或执行机制的离线回归 |
| [tests/test_robot_ssh_state.py](../tests/test_robot_ssh_state.py) | 对应积木、编译、视觉或执行机制的离线回归 |
| [tests/test_startup_pose.cjs](../tests/test_startup_pose.cjs) | 对应积木、编译、视觉或执行机制的离线回归 |
| [tests/test_task_motion.cjs](../tests/test_task_motion.cjs) | 对应积木、编译、视觉或执行机制的离线回归 |
| [tests/test_turn_restore.cjs](../tests/test_turn_restore.cjs) | 对应积木、编译、视觉或执行机制的离线回归 |
| [tests/test_walk_distance.cjs](../tests/test_walk_distance.cjs) | 对应积木、编译、视觉或执行机制的离线回归 |
| [tools/robot/bodyhub_fsm_patch.py](../tools/robot/bodyhub_fsm_patch.py) | 已识别BodyHub回调漏解锁的检查与显式修补工具 |
| [tools/robot/bodyhub_recover.py](../tools/robot/bodyhub_recover.py) | BodyHub状态检查与有时限的stop/reset恢复工具 |

## 组员使用与依赖

电脑准备 Python 3.8+、Node.js 18+；连接机器人安装 Paramiko。在仓库根目录执行：

```bash
python -m pip install paramiko
python backend/server.py
```

用 Python 3 命令为 `python3` 的系统替换上述命令，然后打开终端显示的本机地址，默认 `http://127.0.0.1:8765/`。普通取物示范无需模型 API 密钥，也无需在电脑安装整套 ROS。

机器人需要 ROS 1、BodyHub、相机 `sensor_msgs/Image`、cv_bridge、OpenCV/NumPy 和乐聚运动库；当前相机话题为 `/camera/color/image_raw`，播报需要 `/aiui/text_to_speak` 和 `ros_AIUI_node.srv.textToSpeak`。启动器优先加载 Noetic，其次 Kinetic，再加载账户下的 catkin 工作空间；`/usr/bin/python` 与机器人所装 ROS 和库必须匹配。机器人 IP、SSH 端口、用户账户应由各自连接设置填写。

换机器人或实验布置后，重新核对舵机映射、开机姿态、双臂路径、夹爪角度、行走距离、HSV 和图像左右关系。仓库工程保留本次实测参数，软件校验及模拟通过不能代替实际取放与平衡验收。恢复工具的底层补丁默认仅检查，部署步骤见 [恢复说明](任务失败后恢复_操作说明.md)。

## 上传前检查

在仓库根目录核对 `git status --short`、`git diff --check` 和实际差异，确认本表中的修改及新增文件完整。将代码、工程、测试素材和文档一起提交到功能分支，再通过 PR 合入；本轮整理没有自动上传或提交。

离线回归入口：

```bash
node --test tests/*.cjs
python -m unittest discover -s tests -v
```

Python 视觉回归需要 OpenCV 和 NumPy；浏览器交互回归另按 README 的 Playwright 步骤执行。测试使用假 ROS/相机或本机临时目录，不需要连接机器人。应分别记录离线、浏览器和实机验证范围。

以下内容保持在仓库之外：`__pycache__`、虚拟环境、`node_modules`、SSH 私钥、认证密码、API 密钥、本机 `.env`、浏览器状态，以及机器人 `~/.local/share/robanstudio/jobs/` 历史记录和运行状态。临时编译代码、备份、整个 RobotVLM/ROS 工作空间也无需打包；保留原本受版本管理的两个 Python 导出示例。
