# RobanStudio

经典乐聚 Roban（ROS 1 / BodyHub）的网页动作编辑器。在横向画布上连接积木，编辑单关节、同步姿态和可复用的关键帧动作，并导出 Python 脚本。

前端位于 `frontend/`，包含积木编辑器、动作库和浏览器使用的轨迹编译器。后端位于 `backend/`，提供本机 HTTP 服务、SSH 执行、课程动作导入、MyBlock 源码校验与 AI 编写。后端通过 Node.js 调用同一个编译器。跨前后端的回归测试位于 `tests/`。

## 打开和使用

1. 在 Edge 或 Chrome 中打开 [frontend/index.html](frontend/index.html)。网页使用同目录的本地资源，可离线运行，无需安装前端依赖。
2. 首次打开时，示例画布上的“摇头”来自课程原脚本。双击它可查看和修改 5 个全身姿态。在资源库里点击积木会插入选中块之后。直接拖到画布可放置草稿，再用两个端口连接。
3. 在「轨迹」中新建动作，为各关节设置关键帧。多处调用默认共享一份定义。双击画布中直接调用的轨迹、动作组或积木组合，若已有多处引用，可在「保存范围」选择更新全部或只为当前步骤另存副本。
4. 工程名称旁的菜单可以打开或下载含积木、连线、坐标和动作库的 `.roban.json`。Ctrl+S 下载工程，Ctrl+Z 撤销，Ctrl+Shift+Z 重做。跨过打开文件或新建工程的边界时会先提示确认。
5. 底部可以切换 Python 预览和执行顺序。导出 Python、复制和运行使用从「开始」沿线可达的主程序，遇到断开的积木、空循环或两个分支都跳过的条件会先提示。工程下载仍保留断开的积木。输入无效时请按提示修正，或按 Esc 恢复原值。

**恢复工程和源码**　浏览器保留最近工程，每个标签页另存一份刷新时使用的恢复副本。多个页面分别编辑时，发生冲突的页面会提示「其他页已更新」。可下载该页工程，或从工程菜单选择「设为最近工程」。未保存的 MyBlock 源码和说明仅暂存在当前标签页，校验通过后仍需保存到工程。关闭标签页、清理浏览器数据或存储空间不足时，恢复副本可能丢失。重要版本请下载工程文件。

## 循环与条件

在「资源库 → 积木 → 流程示例」点击 **第一轮举手，之后点头**。画布会插入一个循环，自动选中里面的「如果…否则」。循环共 3 轮，第 1 轮举手，第 2、3 轮各点头一次。试着把「第几轮」改成 2，两条分支的轮次提示和下方 Python 预览会一起更新。这个例子的判断不需要传感器。

自己搭建时，在「流程控制」插入「循环」，直接在标题栏改次数。把「如果…否则」拖到循环内，再把动作拖到「满足时」和「否则」。也可以点区域内的「＋」再从资源库选择积木。每个区域都按从上到下的顺序执行，空分支会跳过。已有积木可拖进区域、跨分支移动，或在属性栏选择「移到主程序」。收起只改变显示。

点击画布上的条件，在右侧依次选判断来源、比较方式和目标值。选中循环或条件时，「Python 预览」会标出对应的 `for` 或 `if` 语句。

| 判断来源 | 例子 | 使用说明 |
| --- | --- | --- |
| 当前轮次 | 当前轮次等于 1 | 仅在循环内可选，从 1 开始，嵌套时读取最内层循环的轮次。支持等于、不等于和大小比较。 |
| 开关信号 | `/sensor_ready` 为真 | 读取下一条 ROS `std_msgs/Bool` 消息，预期结果可选真或假。 |
| 数值比较 | `/distance` 小于 0.5 | 读取 ROS `std_msgs/Float32`，支持 `<`、`<=`、`>`、`>=`。请按发布端核对话题、类型和单位。 |
| Python 判断函数 | 识别红球为真 | 工程中有返回布尔值且不调用机器人动作或等待方法的 Python 模块时可选。输入参数可按调用位置单独修改。 |

上表中的话题是示例。信号和函数判断可设置「连续满足」和「最多读取」。例如连续满足 2 次、最多读取 5 次，首次连中 2 次就执行一次「满足时」，读满 5 次仍未连中才走「否则」。读取超时、收到非有限数值或判断函数报错会中止程序。

工作台能打开 v1 工程，原有循环体和分支里的模块会显示为单步调用。使用内嵌步骤、新比较条件或「为假」判断时，保存的工程版本会升到 v2。请用新版工作台打开，旧版无法执行这些条件。

## 预设动作与真机运行

从「动作组」点击一个课程动作，即可插到当前积木之后。双击画布上的组，展开对应步骤，可以修改全身姿态的 22 个关节、过渡与停留时长，也可以逐个编辑轨迹关键帧的时刻、目标角及左右贝塞尔控制点。配乐动作另有音频文件名和播放后间隔。多次插入同一动作组共享工程内的一份定义。

动作组资料取自下载的 `ros_actions_node/scripts/`。例如「摇头」保留 5 个全身姿态，「点头」保留 2 个关键帧，「抱箱子」来自 `CRAIC/action_files/抱箱子.tact`。组的编辑窗口显示源文件，需要时可与课程脚本对照。取自感知或竞赛脚本的运动片段在库中单独列出。到达姿态时长为 0 的原始帧交给课程 SDK 按其最短插值间隔处理。

重新导入动作组会比较工程中的实际步骤。内容不同的版本分别保留，同名条目按序号区分。绑定课程源码步骤时，工程同时保留绑定前的可编辑源码，运行时只调用所选实现。选择「未选择执行函数」可恢复这份源码。旧版工程若已丢失绑定前的修改，只能从原文件或其他备份找回。

「轨迹」页保留独立预设和工程内保存的关节曲线。课程动作在「动作组」里选用，单段贝塞尔动作还可从积木属性导出当前的关节轨迹。下表列举两类素材。

| 预设 | 编排范围 | 数据来源 |
| --- | --- | --- |
| 低头 | 22 轴，1000 ms，包含四肢姿态 | `folder/src/ros_museum_docent/scripts/bow_head.py` |
| 头部回正 | 仅 22 号俯仰轴，800 ms | 编辑器的头部演示工程 |
| 举手 | 22 轴，6900 ms | `src/ros_actions_node/scripts/举手.py` |
| 伸展手臂 | 22 轴，3000 ms | `src/ros_actions_node/scripts/伸展手臂.py` |

**启动本机工作台。** 在 Windows 电脑上准备 Python 3.8+ 和 Node.js 18+，在 RobanStudio 根目录运行以下命令。如果需要连接机器人，先用同一个 Python 安装 Paramiko。

```powershell
python -m pip install paramiko
python backend/server.py
```

打开 [本机工作台](http://127.0.0.1:8765/)。端口被占用时可用 `python backend/server.py --port 8766`。macOS 使用同一个入口，若 Python 3 的命令为 `python3`，将上述两条命令中的 `python` 换成 `python3`。只做离线编程也可直接打开 `frontend/index.html`，通过工程菜单导入和导出工程文件。

**连接和运行。** 先确认机器人上的 ROS master 和 BodyHub 已启动。在终端使用 `ssh -p 端口 用户名@机器人地址` 核对并保存主机指纹，再在「经典 Roban」连接设置里填写同一地址、用户名和端口。可以输入密码，也可以留空使用本机 SSH 密钥或 SSH agent。要固定本次服务的目标，可用 `python backend/server.py --robot 主机名 --user 用户名` 启动。

新建工程，依次插入「低头」「等待 500 ms」「头部回正」。点击「运行」后，本机用共享编译器重新校验工程，再通过同一 SSH 通道把当前主链的脚本上传到机器人账户下的 `~/.local/share/robanstudio/`。机器人端加载 `/opt/ros/kinetic/setup.bash` 和 `~/robot_ros_application/catkin_ws/devel/setup.bash`，使用 `/usr/bin/python` 执行。页面显示机器人最近上报的积木，连接窗口中可展开「机器人输出」。短于状态轮询间隔的积木可能一闪而过或未显示高亮。

**停止与重连。** 「停止」请求中断本次任务；运动程序完成 BodyHub 复位后才确认已停止，复位失败会报告错误。关闭网页或本机服务后机器人任务仍可继续。断线后用相同机器人账户重新连接可以查看原任务并请求停止。软件停止需要 SSH 通信和机器人端响应。

## AI 构建器

无需密钥也可以打开「AI 构建器 → 预览内置流程 · 红球互动」，展开判断函数和组合步骤，试用插入与撤销。界面会明确标注内置示例。

点击「模型设置」，填写兼容 Chat Completions 的 API 基址、模型 ID 和 API Key。使用本机服务时，页面设置只在该服务进程内生效，也可以用 `ROBAN_LLM_BASE_URL`、`ROBAN_LLM_MODEL` 和 `ROBAN_LLM_API_KEY` 配置启动环境。应用会在基址后添加 `/chat/completions`。

「Agent 对话」中可以自由输入任务，底部下拉框选择工作方式。

| 方式 | 可以这样提要求 | 采用时的变化 |
| --- | --- | --- |
| 插入新流程 | “从 /chin_camera/image 检测蓝色圆形，连续两次出现就举手，最多检查 6 帧。未检测到就点头。” | 在选中块之后插入积木和依赖，可一次撤销 |
| 修改主程序 | “把连续确认改成 3 次，最多 7 次。保留原有分支动作。” | 对照步骤差异后替换已连接的主程序，保留独立积木与模块库。适用于有 1 至 64 个执行步骤的主程序 |
| Python 模块 | “写一个判断函数，检测偏差的绝对值是否小于阈值。把阈值和话题作为参数。” | 采用到源码编辑器，核对后保存。可用的判断函数会自动插入条件积木 |

模型可以复用目录中的模块和动作，也能写新的积木组合及受限 Python 算法。一次流程草稿最多新增 16 个模块，每段最多 64 步。本机服务检查流程、引用和 Python 语法树，校验失败时最多请求模型修订一次。可以继续提出修改要求，或放弃草稿。**生成和采用都不会自动运行机器人。** 静态校验不能证明识别精度、环境兼容性或动作效果。

发送任务时，模型会收到描述、可用动作 ID 和名称、接口说明及相关对话上下文。编排流程还会发送模块名称、ID、输入默认值和接口信息。修改主程序会附带已连接步骤及参数，修改源码或继续修订草稿会附带相应内容。工作台不会自动上传其他模块的实现或关节轨迹文件。最近保存的模块对话保留在当前标签页的会话存储中，工程文件不包含模型配置或对话记录。

直接打开静态页面时，浏览器只能访问允许跨域请求的模型服务，密钥在刷新或关闭页面后清除。静态页面能组合已有模块，能查看和复制新 Python 草稿。新 Python 实现需要通过本机服务校验后才能保存到工程。

### 摄像头、计算与动作

视觉程序可用 ROS 1 的 `sensor_msgs.msg.Image` 和 `rospy.wait_for_message` 获取图像，用 `CvBridge().imgmsg_to_cv2` 转为 BGR 帧，再用 OpenCV 和 NumPy 编写真正的识别逻辑。课程追踪示例的图像话题为 `/camera/color/image_raw`，下巴相机示例为 `/chin_camera/image`。任务中最好指定实机发布的话题。

动作可使用 `robot.play_action('动作ID')`，当前工程和预设的 ID 列在右侧编辑器中。也可用 `robot.move_joint(joint, deg, ms)` 或 `robot.pose({joint: deg}, ms)` 指定运动。视觉模块在机器人上需要 ROS、cv_bridge 和源码所引用的视觉库；纯运动模块可直接使用 BodyHub。

### 直接写代码

打开「AI 构建器 → 模块源码」手写函数。首个参数为 `robot`，其余参数必须提供数字、布尔或文本默认值，保存后会显示在积木属性里。下面的函数可以用于判断有符号误差是否足够小。

```python
import rospy
from std_msgs.msg import Float32


def centered(robot, tolerance=0.15, topic='/lab/offset'):
    msg = rospy.wait_for_message(topic, Float32, timeout=2)
    return abs(msg.data) < tolerance
```

可在允许的 Python 子集内写辅助函数、条件、循环和数值计算。判断函数一次只处理一个样本，不调用 `robot` 的运动或等待方法。辅助函数可以用下划线开头，以区分公开入口。旧模块的 `def run(robot):` 仍优先作为入口。多处调用共用同一份源码，修改函数签名时要兼顾已有调用参数。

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

## 开发与测试

`frontend/core.js` 负责图校验、依赖和 Python 编译。`flow.js` 处理嵌套步骤的定位、移动与轮次范围，`flow-card.js` 在画布上渲染循环和条件。`program.js` 处理 AI 草稿、模块引用和画布片段替换。`agent.js` 负责对话与审阅，`model.js` 负责模型设置和请求，`modules.js` 负责组合编辑。属性栏和组合编辑器共用 `controls.js`。后端通过 Node.js 复用前端编译器和 Python 检查逻辑。

```powershell
node --test tests/test_program.cjs tests/test_flow.cjs tests/test_project_session.cjs
python -m unittest discover -s tests -v
```

测试使用模拟模型和 ROS 消息，不需要 API 密钥和机器人。合成图像用例需要 OpenCV 和 NumPy，缺少依赖时会跳过。

浏览器回归可在本机工作台启动后运行。下列测试各自创建隔离浏览器上下文，覆盖编辑与多页恢复、连线与长画布、循环与条件分支、模型设置与过期草稿。模型请求由测试拦截。

```powershell
playwright-cli open http://127.0.0.1:8765/
playwright-cli run-code --filename=tests/studio_editing.js
playwright-cli run-code --filename=tests/studio_canvas.js
playwright-cli run-code --filename=tests/studio_flow.js
playwright-cli run-code --filename=tests/agent_send.js
playwright-cli close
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
