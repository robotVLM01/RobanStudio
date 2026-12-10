# RobanStudio

经典乐聚 Roban（ROS 1 / BodyHub）的网页动作编辑器。在横向画布上连接积木，编辑单关节、同步姿态和可复用的关键帧动作，并导出 Python 脚本。

前端位于 `frontend/`，包含积木编辑器、动作库和浏览器使用的轨迹编译器。后端位于 `backend/`，提供本机 HTTP 服务、SSH 执行、课程动作导入、MyBlock 源码校验与 AI 编写。后端通过 Node.js 调用同一个编译器。跨前后端的回归测试位于 `tests/`。

## 打开和使用

1. 在 Edge 或 Chrome 中打开 [frontend/index.html](frontend/index.html)。网页使用同目录的本地资源，可离线运行，无需安装前端依赖。
2. 首次打开时，示例画布上的“摇头”来自课程原脚本。双击它可查看和修改 5 个全身姿态。在资源库里点击积木会插入选中块之后。小屏可在「资源库」「画布」「属性」之间切换。直接拖到画布可放置草稿，再用两个端口连接。
3. 在“轨迹”中新建动作，为各关节设置关键帧。点击已保存的动作可以插入调用，双击画布上的调用块可修改原动作。多处调用共享一份定义。
4. 展开工程名称旁的菜单，选择「下载工程文件」可导出含积木、连线、坐标和动作库的 `.roban.json`。「打开工程文件」可恢复工程。浏览器也会保留最近编辑的工程。撤销与重做支持 Ctrl+Z 和 Ctrl+Shift+Z。
5. 底部可以切换 Python 预览和执行顺序。页面右上角的「导出 Python」可以下载当前工程的 UTF-8 编码脚本，默认从开始块沿连接执行。若存在断开的积木，会提示选择是否仅导出已连接部分。

## 预设动作与真机运行

从「动作组」点击一个课程动作，即可插到当前积木之后。双击画布上的组，展开对应步骤，可以修改全身姿态的 22 个关节、过渡与停留时长，也可以逐个编辑轨迹关键帧的时刻、目标角及左右贝塞尔控制点。配乐动作另有音频文件名和播放后间隔。多次插入同一动作组共享工程内的一份定义。

动作组资料取自下载的 `ros_actions_node/scripts/`。例如「摇头」保留 5 个全身姿态，「点头」保留 2 个关键帧，「抱箱子」来自 `CRAIC/action_files/抱箱子.tact`。组的编辑窗口显示源文件，需要时可与课程脚本对照。取自感知或竞赛脚本的运动片段在库中单独列出。到达姿态时长为 0 的原始帧交给课程 SDK 按其最短插值间隔处理。

「轨迹」页保留独立预设和工程内保存的关节曲线。课程动作在「动作组」里选用，单段贝塞尔动作还可从积木属性导出当前的关节轨迹。下表列举两类素材。

| 预设 | 编排范围 | 数据来源 |
| --- | --- | --- |
| 低头 | 22 轴，1000 ms，包含四肢姿态 | `folder/src/ros_museum_docent/scripts/bow_head.py` |
| 头部回正 | 仅 22 号俯仰轴，800 ms | 编辑器的头部演示工程 |
| 举手 | 22 轴，6900 ms | `src/ros_actions_node/scripts/举手.py` |
| 伸展手臂 | 22 轴，3000 ms | `src/ros_actions_node/scripts/伸展手臂.py` |

**启动本机工作台。** 在 Mac 或 Linux 电脑上准备 Python 3.8+、Node.js 18+ 和系统 OpenSSH，在 RobanStudio 目录运行：

```sh
python3 backend/server.py
```

打开 [本机工作台](http://127.0.0.1:8765/)。页面和 Python 服务使用同一地址，服务只监听本机。若该端口已被录制器等程序占用，可用 `python3 backend/server.py --port 8766` 换端口。双击 `frontend/index.html` 仍可离线编程。通过工程菜单中的「下载工程文件」和「打开工程文件」可在两种打开方式之间转移工程。

**Windows 后端。** 上面的 `server.py` 依赖系统 OpenSSH、Unix 域套接字（`ControlMaster -S`）和 `/tmp`，无法在 Windows 原生运行。Windows 请改用 paramiko 版后端 `backend/server_win.py`：

```sh
pip install paramiko
python backend/server_win.py
```

它与 `server.py` 共用同一套 HTTP 服务、编译、动作导入与 AI 逻辑，只是把 SSH 传输换成纯 Python 的 paramiko（不依赖系统 `ssh`、无需密钥，跨平台），因此既能在 Windows 上原生运行，也能用密码登录。打开 [http://127.0.0.1:8765/](http://127.0.0.1:8765/)，在画布上方的「经典 Roban」连接设置里填写地址、用户名、端口和密码即可连接。

两套后端的区别：`server.py`（Linux/macOS）用系统 OpenSSH，密钥/agent 免密登录，走 ControlMaster 长连接；`server_win.py`（Windows，也可在 Linux/macOS 使用）用 paramiko，支持密码与密钥登录，连接复用 paramiko 通道。其余功能与页面完全相同。

**连接和运行。** 保持机器人端的 ROS master 和 BodyHub 运行。在画布上方的「经典 Roban」连接设置里填写实际地址、用户名、SSH 端口和密码并连接。密码留空时，Linux/macOS 后端用默认密钥或 SSH agent 免密登录（先用系统 SSH 核对主机指纹，并确保该用户名可非交互登录）；填写密码时，Windows 后端用 paramiko、Linux/macOS 后端用 sshpass 直接密码登录。本机服务读取已知主机记录。自定义私钥可先加入 SSH agent。需要固定本次操作目标时可用 `python3 backend/server.py --robot 主机名 --user 用户名` 启动（Windows 为 `python backend/server_win.py --robot 主机名 --user 用户名`）。

新建工程，依次插入「低头」「等待 500 ms」「头部回正」。点击「运行」后，本机用共享编译器重新校验工程，再通过同一 SSH 通道把当前主链的脚本上传到机器人账户下的 `~/.local/share/robanstudio/`。机器人端加载 `/opt/ros/kinetic/setup.bash` 和 `~/robot_ros_application/catkin_ws/devel/setup.bash`，使用 `/usr/bin/python` 执行。页面显示机器人最近上报的积木，连接窗口中可展开「机器人输出」。短于状态轮询间隔的积木可能一闪而过或未显示高亮。

**停止与重连。** 「停止」请求中断本次任务；运动程序完成 BodyHub 复位后才确认已停止，复位失败会报告错误。关闭网页或本机服务后机器人任务仍可继续。断线后用相同机器人账户重新连接可以查看原任务并请求停止。软件停止需要 SSH 通信和机器人端响应。

## 用 AI 编写 MyBlock

点击顶部的 **模型设置**，直接在右侧面板填写兼容 Chat Completions 的 API 基址、模型 ID 和 API Key，点击「保存设置」。从本机服务打开时，配置在当前服务进程中生效，也可以通过 `ROBAN_LLM_BASE_URL`、`ROBAN_LLM_MODEL` 和 `ROBAN_LLM_API_KEY` 配置服务。

直接打开 `frontend/index.html` 或使用静态网页时，同一面板也能配置模型。浏览器会连接允许跨域请求的供应商，密钥在刷新或关闭页面后清除。生成的草稿可以对照、继续修改和复制；要校验并插入画布，请在本机服务工作台打开「模块源码」并粘贴草稿。两种模式的工程下载均只包含工程数据。

打开顶部的 **MyBlock 构建器**，在「Agent 对话」里描述输入、判断条件和动作。例如“从下巴相机取图，检测圆形红球，连续两帧确认后举手一次，忽略方形红色物体”。构建记录显示读取上下文、生成源码及静态校验的进度。校验失败时，模型最多修订一次。可展开草稿查看源码，编辑已有实现时还能对照修改前后的版本。

点「采用草稿」后可以编辑和校验源码，再点「保存并插入画布」。也可以基于上一版草稿或当前模块源码继续提出修改要求。双击已保存的 MyBlock 可重新编辑，多处调用共享同一个函数。在同一浏览器标签页切到「Agent 对话」，还可以回看最近保存的构建记录。收起构建器后，再次打开可接着编辑。标题栏里的「新建」可开始另一个模块。机器人运动由「运行」或执行导出的 Python 程序触发。

### 摄像头、计算与动作

视觉程序可用 ROS 1 的 `sensor_msgs.msg.Image` 和 `rospy.wait_for_message` 获取图像，用 `CvBridge().imgmsg_to_cv2` 转为 BGR 帧，再用 OpenCV 和 NumPy 编写真正的识别逻辑。课程追踪示例的图像话题为 `/camera/color/image_raw`，下巴相机示例为 `/chin_camera/image`。任务中最好指定实机发布的话题。

动作可使用 `robot.play_action('动作ID')`，当前工程和预设的 ID 列在右侧编辑器中。也可用 `robot.move_joint(joint, deg, ms)` 或 `robot.pose({joint: deg}, ms)` 指定运动。视觉模块在机器人上需要 ROS、cv_bridge 和源码所引用的视觉库；纯运动模块可直接使用 BodyHub。

### 直接写代码

打开 **MyBlock 构建器 → 模块源码** 编辑 Python，例如定义 `def wave_hand(robot):`。模块名自动取自入口函数，保存后画布和「资源库 → 模块」会显示 `wave_hand`。如果辅助函数也只接收一个 `robot` 参数，可以用下划线开头的名称，例如 `_raise_arm`。已有源码包含 `def run(robot):` 时，工作台优先用 `run` 作为入口。可随时点「校验源码」查看报错位置。本机服务提供完整校验和保存。离线时可以查看、手动编辑和复制源码。已保存的定义及其动作引用会随工程导出。

### 用已有积木封装步骤模块

在「资源库 → 模块」选择「封装画布片段」，指定起止积木，核对步骤后点“封装并替换片段”。也可以选择「新建积木组合」，从空白步骤表开始。双击调用块可查看和修改步骤。步骤模块可使用关节运动、同步姿态、等待、轨迹调用、全身姿态帧、轨迹关键帧与同步配乐。

### 导入已有录制动作

点「动作组 → 导入动作组」，选择预录的 `.act.json`、`.head.json` 或课程编辑器的 `.tact` 文件。核对轨道后点「保存动作组」，可从组内步骤编辑各帧。在「轨迹 → 导入轨迹」导入同类文件则单独保存关节曲线。越界关键帧可在轨迹草稿中修正。原生 TACT 刻度和控制点的横向偏移按每刻度 10 ms 换算。

本机服务还可静态读取课程 `.py`。整组姿态、贝塞尔轨迹和受支持的配乐调用分别转换为相应步骤。对于原版视觉、播报和状态检测函数，动作组用「模块」保存其入口和来源。例如「数字识别并播报」在等待 2 秒后调用识别函数。双击动作组并展开「模块」即可查看 Python 源码。

导入含自定义逻辑的脚本时，能够独立表示的步骤可拆成积木，剩余片段或完整 ROS 节点保存在源码占位中。动作组可随工程保存和重开。在「模块实现」选择课程函数或工程已有的 MyBlock 后，可随主程序导出或通过 SSH 运行。主程序中已保存源码、尚未指定运行函数的步骤会显示「未选择执行函数」。

全身姿态组在机器人上运行时使用 `ros_actions_node` 的原版 `client_action.action`。配乐组需在机器人课程音乐目录中有同名音频文件。


桌面 `src/leju_test_nodes/scripts/local_motion_recorder/config/projects/shakehead.head.json` 可以用于验证往返。虽然文件名带有 `head`，它也包含身体其他关节的静态轨道。录制器的 `.timeline.json` 保存分部位的编辑工程，需要先在录制器里导出为动作序列。

### 导出脚本的本地运行环境

桌面 `folder/.bashrc` 加载 ROS Kinetic；`src/leju_lib_pkg` 提供 `motion.motionControl` 和 `motion.bezierPlan`。在已启动 BodyHub、加载对应 catkin 工作空间的机器人或仿真终端中，用能导入这些模块和 `rospy` 的 Python 执行导出的脚本。网页本身可离线使用。

运动关键帧使用 10 ms 刻度，等待积木使用整数毫秒。导出脚本从 BodyHub 的 22 轴角度缓存按 ID 取起点，用 SDK 的单关节贝塞尔规划器计算轨迹，在每个刻度一起下发所选关节。短轨道结束后保持其最后一个规划角，整段下发后等待控制器进入 `pause`。本地 SDK 的多关节封装按 100 个采样点补齐短段，且可能在其他关节仍运动时补入未经限速的目标角。单关节规划保留原 SDK 的角度和速度限制，轨迹结束时的角度仍受限速影响。

手臂 13–18 号的左右侧在本地录制器 `recorder_core.py` 与行走控制器 `BodyHubNode.cpp` 中标注相反，界面以肩肘部位和舵机 ID 标识。工程文件和控制命令均使用原始 ID。

导出回归测试在开发机上通过 Node.js 调用网页编译器，通过 Python 3 加载本地 SDK 的规划算法，并记录模拟的 BodyHub 命令。可在 RobanStudio 目录运行：

```sh
ROBAN_SDK_SRC="$HOME/Desktop/src/leju_lib_pkg/src" python3 -m unittest discover -s tests -v
node --test tests/*.cjs
```

## 原桌面软件怎样表达动作

原桌面软件有两个编辑层次。在时间轴上可以先插入全身关键帧，再单独编辑手部或其他部位。每 100 个时间轴刻度（100f）代表 1 秒。编辑好后可以把这段轨迹生成为一个模块，拖到主程序的开始块之后，并在代码视图中取得动作数据。乐聚手册说明 Python 脚本可放在机器人 `~/robot_ros_application/catkin_ws/src/ros_actions_node/scripts/` 中执行。[原桌面软件界面（乐聚手册，第 14 页）](https://mkp-res.hc-cdn.com/marketplace/public/appv2/attachment/C36/3EF/481/0000000000C363EF481.20250401030132.6728f55166bd4fdb9622a90ad0298115.pdf#page=14) · [课程中用原软件生成动作的过程](https://github.com/LiNY2-01/BUPT-ROBAN-SIM/blob/a47524e9474f2223f94a326ecb91e26919e0741e/caai_roban_challenge/higher_vocational_schools/Readme.md#L256-L284) · [乐聚开发手册：脚本下载与执行](https://robandoc.lejurobot.com/socket/index.html)

### 按舵机分别设置关键点

桌面软件生成的样例使用舵机 ID 字符串作字典键，如 `"22"`。每个关节都有自己的关键点列表，每个点带有三对数值。

| 在一个关键点中的位置 | 含义 |
| --- | --- |
| 第一对 | 从本动作开始计的绝对时间（毫秒）、目标关节角（度） |
| 第二对 | 左侧贝塞尔控制点相对该关键点的时间与角度偏移（毫秒、度） |
| 第三对 | 右侧贝塞尔控制点相对该关键点的时间与角度偏移（毫秒、度） |

低头样例含 22 条舵机轨迹。仅摘出 22 号这一条，原值为 `"22": [[[1000, 12.9], [0, 0], [0, 0]]]`，表示在动作开始后 1 秒把该关节的目标角设为 12.9°。后两对零属于这条轨迹的控制点偏移。其他多帧样例含非零偏移，重新保存已有动作时需要保留。样例先用 `node_initial()` 初始化，再调用 `client_action.custom_action([], bow_head_frames)`；第一个参数是音乐列表，空列表表示没有配乐。[低头脚本](https://github.com/yuan48/Roban_real_museum/blob/4c5c9a62d29dddb71ae5f6dcf41b2c4d1a69af8a/%E3%80%90%E4%BB%BB%E5%8A%A1%E4%B8%89%E3%80%91%E5%AF%BC%E8%88%AA%2B%E8%AF%AD%E9%9F%B3%E5%8D%9A%E7%89%A9%E9%A6%86/roban%E4%BB%A3%E7%A0%81/%E5%9B%BE%E5%83%8F%E8%AF%86%E5%88%AB%E5%8C%B9%E9%85%8D/bow_head.py#L5-L14) · [多帧数据](https://github.com/LiNY2-01/BUPT-ROBAN-SIM/blob/a47524e9474f2223f94a326ecb91e26919e0741e/caai_roban_challenge/higher_vocational_schools/scripts/frames.py#L5-L17) · [控制点计算](https://github.com/yuchenlogin/BUPT-ROS-noetic-workspace/blob/b8b12644e36b1a5e7fbf07a91a885cf5eb384228/src/leju_lib_pkg/src/motion/bezierPlan.py#L25-L36) · [执行函数](https://github.com/yuchenlogin/BUPT-ROS-noetic-workspace/blob/b8b12644e36b1a5e7fbf07a91a885cf5eb384228/src/leju_lib_pkg/src/lejufunc/client_action.py#L76-L96)

### 整组姿态按段执行

另一种接口 `client_action.action(act_frames)` 接收有序的姿态列表。每项写成 `(22 个目标角组成的列表, 到达该姿态的时长毫秒, 到达后停留的毫秒数)`。角度按舵机 ID 1 到 22 排列。若相邻两项的时长为 500 和 800，且中间没有停留，第二项目标位于动作开始后的 1300 毫秒。导出器必须保留“段时长”和“绝对时间点”的区别。此版 `action()` 会在输入列表开头插入起始姿态，重复调用封装动作时应为每次调用提供独立列表。[整组姿态执行](https://github.com/yuchenlogin/BUPT-ROS-noetic-workspace/blob/b8b12644e36b1a5e7fbf07a91a885cf5eb384228/src/leju_lib_pkg/src/lejufunc/client_action.py#L99-L112) · [时长与停留的处理](https://github.com/yuchenlogin/BUPT-ROS-noetic-workspace/blob/b8b12644e36b1a5e7fbf07a91a885cf5eb384228/src/leju_lib_pkg/src/lejufunc/bezier.py#L25-L39) · [课程中的 22 关节示例](https://github.com/LiNY2-01/BUPT-ROBAN-SIM/blob/a47524e9474f2223f94a326ecb91e26919e0741e/caai_roban_challenge/higher_vocational_schools/scripts/bodyhub_action.py)

## 这些格式怎样映射到积木

| 积木 | 界面与导出方案 |
| --- | --- |
| 关节转到 | 选关节，填目标角度和过渡时长。例如“头部俯仰，12.9°，1 秒”。导出时使用目标机核实过的起始角，保留其余关节的姿态。 |
| 同步姿态 | 在同一块里增选关节，设置各自的目标角和一个共同到达时间。导出为同一动作里的多条轨迹。当作一个动作下发，保留同步关系。 |
| 调用动作 | 从动作库选择命名动作。例如“低头”在主画布上只占一块，对应一个 Python 函数。自定义函数和轨迹随脚本导出；已有课程动作保留已核实的调用参数和完成条件。 |
| 等待 | 独立表示上一动作结束后的停留。关节从起姿过渡到目标角的过程由轨迹时长表达。 |

课程中的头部姿态函数把俯仰写在 22 号位置，BodyHub 仿真代码在接收关节位置后把度换算为弧度。两处可以分别核对界面上的部位标签和单位。[课程的头部姿态](https://github.com/LiNY2-01/BUPT-ROBAN-SIM/blob/a47524e9474f2223f94a326ecb91e26919e0741e/caai_roban_challenge/higher_vocational_schools/scripts/public.py#L128-L140) · [关节单位换算](https://github.com/yuchenlogin/BUPT-ROS-noetic-workspace/blob/b8b12644e36b1a5e7fbf07a91a885cf5eb384228/src/bodyhub/src/SimControl.cpp#L211-L217)

建议第一条验证程序为 **开始 → 低头 → 等待 0.5 秒 → 抬头**。可以先用原桌面软件的低头动作检查读写后关节 ID、绝对时间、目标角和控制点能否逐项对应，再验证连续积木的执行顺序。

## 真机适配要核对的两个细节

1. **单个舵机的起始角。** 同一公开教学版本中，`GetJointAngle` 服务始终返回整组缓存，Python 自动补零时刻关键点时却按本次所选关节的顺序读取。例如只编辑 22 号舵机，代码可能取到第 1 个角。适配这版时，应从完整状态按 `servo_id - 1` 取角并显式建立起点。缓存是否代表实际角度、关节编号和各关节限位，须以实验室的版本核对。界面中留空的关节不能默认写成零度。[同一版本的 BodyHub 服务](https://github.com/yuchenlogin/BUPT-ROS-noetic-workspace/blob/b8b12644e36b1a5e7fbf07a91a885cf5eb384228/src/bodyhub/src/BodyHubNode.cpp#L1957-L1961) · [补帧、限位与发送](https://github.com/yuchenlogin/BUPT-ROS-noetic-workspace/blob/b8b12644e36b1a5e7fbf07a91a885cf5eb384228/src/leju_lib_pkg/src/lejufunc/bezier.py#L42-L98)
2. **脚本完成与动作完成。** 官方 Socket 的 `exec_download_file` 按文件路径启动脚本，无返回值。积木程序宜在同一 Python 进程内顺序调用动作。公开教学版在发送完关节轨迹后调用 `WaitTrajectoryExecute(True)`，其实现等待 BodyHub 进入 `pause`；这表示控制器完成该段轨迹。最后用实验室现有的动作脚本核对 Python 版本、初始化方式、实装动作库和结束逻辑。[官方脚本接口](https://robandoc.lejurobot.com/socket/index.html) · [轨迹等待实现](https://github.com/yuchenlogin/BUPT-ROS-noetic-workspace/blob/b8b12644e36b1a5e7fbf07a91a885cf5eb384228/src/leju_lib_pkg/src/motion/motionControl.py#L175-L182)

原厂关于 Python 接口库及其安装位置的说明见[经典 Roban 运动控制手册](https://robandoc.lejurobot.com/bodyhub/%E8%BF%90%E5%8A%A8%E6%8E%A7%E5%88%B6/index.html)。上面的 GitHub 链接固定到具体提交，分别用于核对原软件生成的数据、教学动作的调用，以及对应版本的库实现。

## 程序块与连线的工程格式

可供对照的同名项目是 `mayank-dev-15/Neural-Network-Playground`。其网页将积木类型、参数及画布位置保存在有 ID 的节点上，边用 `from` 和 `to` 引用节点 ID，导出时把 `nodes` 和 `edges` 一并写入 JSON。该仓库是按名称与功能找到的候选。下例为 RobanStudio 支持的顺序程序。[节点与连线](https://github.com/mayank-dev-15/Neural-Network-Playground/blob/e6ac5acfbe4174b9e686cd5cdbeac8b260053951/web/index.html#L98-L126) · [JSON 导出](https://github.com/mayank-dev-15/Neural-Network-Playground/blob/e6ac5acfbe4174b9e686cd5cdbeac8b260053951/web/index.html#L321-L329)

以“开始 → 头部俯仰转到 12.9°（用时 1 秒）→ 等待 0.5 秒”为例，保存后的工程可以写成下面这样。

```json
{
  "version": 1,
  "nodes": [
    {"id": "s1", "type": "start", "x": 40, "y": 80, "params": {}},
    {"id": "m1", "type": "move_joint", "x": 240, "y": 80,
     "params": {"joint_id": 22, "target_deg": 12.9, "duration_ms": 1000}},
    {"id": "w1", "type": "wait", "x": 440, "y": 80, "params": {"duration_ms": 500}}
  ],
  "edges": [{"from": "s1", "to": "m1"}, {"from": "m1", "to": "w1"}]
}
```

程序从唯一的 `start` 块沿连线执行。上例中，`m1` 的轨迹执行结束后，`w1` 才开始计时。`x`、`y` 只用于恢复画布，节点数组的顺序也可以变化。重新接线会改变执行顺序。第一版是单链，断开的草稿块可以随工程保存，导出时提示哪些块没有接入主程序。若主链成环或同一块有两个后继，导出器提示对应位置，由用户确定顺序。

封装动作块在 `params.action_id` 中引用工程动作库的稳定 ID。动作库保存显示名称和经典 Roban 轨迹，多处调用可共享一份动作定义；导出 Python 时将该定义写成函数，各调用点引用同一函数。多关节同步由同一动作中的多个关节目标表达。后续若加入传感器积木，再给需要传值的端口规定类型与单位，例如把角度输出连到 `target_deg` 输入。
