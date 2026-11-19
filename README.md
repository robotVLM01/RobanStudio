# RobanStudio

经典乐聚 Roban（ROS 1 / BodyHub）的网页动作编辑器。在横向画布上连接积木，编辑单关节、同步姿态和可复用的关键帧动作，并导出 Python 脚本。

## 打开和使用

1. 在 Edge 或 Chrome 中打开 [index.html](index.html)。网页使用同目录的本地资源，可离线运行，无需安装前端依赖。
2. 首次打开会显示“头部动作演示”。选中“关节转到”即可改舵机、目标角和过渡时长。点击工具箱里的积木会插入选中块之后。直接拖到画布可放置草稿，再用两个端口连接。
3. 在“动作库”中新建动作，为各关节设置关键帧。点击已保存的动作可以插入调用，双击画布上的调用块可修改原动作。多处调用共享一份定义。
4. “保存工程”导出含积木、连线、坐标和动作库的 `.roban.json`。“打开”可恢复工程。浏览器也会保留最近编辑的工程。撤销与重做支持 Ctrl+Z 和 Ctrl+Shift+Z。
5. 底部可以切换 Python 预览和执行顺序。“导出 Python”生成以 UTF-8 编码的 `.py`，默认从开始块沿连接执行。若存在断开的积木，会提示选择是否仅导出已连接部分。

导出的脚本用于已加载经典 Roban ROS 工作空间的机器人环境，运动程序依赖 `rospy`、`motion.motionControl` 和 `lejufunc.bezier`。动作过渡和关键帧时间使用 10 ms 刻度；等待块可精确填写整数毫秒。轨迹时长是控制器的目标时标，实际执行耗时还受控制器缓冲与速度限制影响。编辑器只做本地编排和导出。项目已经用浏览器验证文件下载和工程往返，并用模拟 BodyHub 接口执行过导出的脚本；实验室实机、机载 Python 解释器及 SDK 版本仍待验证。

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
