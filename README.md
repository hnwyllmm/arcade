# 夜航街机厅

在浏览器中离线玩街机和经典主机游戏。网页自带 5 个 WebAssembly 模拟核心，游戏文件由你在本机选择。

## 下载游玩

1. [下载离线包 local-arcade.zip](https://github.com/hnwyllmm/arcade/raw/refs/heads/main/local-arcade.zip)，解压播放器。
2. 用较新版本的桌面 Chrome、Edge 或 Firefox 打开 `arcade.html`。如果浏览器限制本地 HTML，可在解压目录用 Python 3 运行 `open_local.py`，它会在本机打开网页。
3. 选一个游戏文件，点 **启动游戏**。街机游戏保留原始 ZIP 和短文件名。主机游戏先取出卡带文件，网页会按后缀选择核心。

| 游戏系统 | 文件 | 模拟核心 |
| --- | --- | --- |
| 街机 | `.zip` | 依 ROM 集选择 FinalBurn Neo 或 MAME 2003-Plus |
| 红白机 / NES | `.nes` | FCEUmm |
| 超级任天堂 / SNES | `.sfc`、`.smc` | Snes9x |
| Game Boy / Game Boy Color | `.gb`、`.gbc` | mGBA |
| Game Boy Advance | `.gba` | mGBA |

部分街机游戏需要匹配版本的 BIOS 或母版 ZIP，可在载入游戏时一并添加。例如，部分 Neo Geo 游戏需要 `neogeo.zip`。首次试机可以选择获准个人非商用游玩的《Gridlee》。[MAME 官方下载页](https://www.mamedev.org/roms/gridlee/)

## 用手柄玩

在 macOS 的 **系统设置 → 蓝牙** 中配对一只或两只手柄，也可以用 USB 连接。点一下播放器页面，再分别按一下每只手柄的按钮。操作面板会显示 **1P 手柄**、**2P 手柄** 和各自的设备名称。播放器通过浏览器的 Gamepad API 读取标准布局手柄，沿用 EmulatorJS 4.2.3 的开源组件和默认按键映射。[EmulatorJS 手柄组件](https://github.com/EmulatorJS/EmulatorJS/blob/v4.2.3/data/src/gamepad.js)

| 操作 | Xbox 手柄 | PlayStation 手柄 |
| --- | --- | --- |
| 移动 | 十字键或左摇杆 | 十字键或左摇杆 |
| 街机投币 / 主机 Select | View（双窗口键） | Create 或 SHARE |
| 街机开始 / 加入，主机 Start | Menu（三横线键） | OPTIONS |
| 游戏动作 | A、B、X、Y 和肩键 | ×、○、□、△ 和肩键 |

两个人可以在同一台电脑上玩支持双人的街机、NES 和 SNES 游戏。街机按游戏要求投币，再用各自的 Start 开始或加入。主机游戏通常在标题画面选双人模式。两人能否同时操作取决于游戏，有些只允许轮流玩。GB、GBC 和 GBA 当前模拟一台掌机，不提供通信线联机。要试同屏对战，可以选作者授权个人非商用游玩的《Alien Arena》。[MAME 官方下载页](https://www.mamedev.org/roms/alienar/)

播放器按浏览器识别顺序分配空位。先单独连接一只可指定它为 1P。如果两只手柄型号相同，开局前按一下任意手柄的按钮，对应的玩家标签会亮起。断开或重连一只时，另一只保留自己的玩家位置。键盘和屏幕按键控制 1P。

若显示“此手柄未报告标准布局”，可将支持多种模式的手柄切换到厂商推荐的 macOS 兼容模式，重新配对。若显示“浏览器未开放手柄”，可在解压目录运行 `python3 open_local.py`，通过本机地址打开播放器。

## 用键盘玩

方向键移动，`5` 投币或 Select，`1` 开始或 Start，`P` 暂停。主机上 `Z`、`X` 对应 B、A，`A`、`S` 对应 Y、X，`C`、`D` 对应 L、R。当前版本的游戏进度保存在本局内存中，结束本局或关闭网页时会释放。

## 从源码构建

需要 Python 3.8 或更新版本及 Git LFS。安装 LFS 后执行以下命令。

```sh
git lfs install
git clone https://github.com/hnwyllmm/arcade.git
cd arcade
git lfs pull
python3 build.py
```

构建生成 `arcade.html` 和 `local-arcade.zip`。Windows 可用 `py -3 build.py`。模拟核心、上游 JavaScript 加载代码和离线 ZIP 均由 Git LFS 保存。资源齐全后，构建和游玩都可离线进行。

`cores.json` 记录文件格式、核心名称和源码地址。`app.js` 负责选游戏和输入，`engine.js` 负责在独立的浏览器框架中启动所选核心。构建采用 EmulatorJS 4.2.3 发布的单线程内核和 RetroArch 运行时。第三方许可原文随离线包附带。[核心来源](cores.json) · [许可文件](licenses/) · [上游构建工具](https://github.com/EmulatorJS/build)
