# 叮收益 (dingDiamond)

[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)

轻量化网易我的世界开发者实时收益监控与真人语音到账播报工具，支持 **Windows、Android、iOS** 三端。

## 核心特性

- **FlClash 风格 Material You 界面**
  - 浅色明净（天空蓝）与暖炭黑 OLED（暖琥珀）双色系，内置 5 套 Material You 主题色。
  - 桌面端自适应左侧栏 + Bento 看板（10 瓣花瓣启停按钮、迷你曲线面积图、Material 3 波浪倒计时条），Windows 采用无边框一体化标题栏与系统托盘常驻。
  - 移动端自适应悬浮毛玻璃胶囊 Dock 栏。
- **实体声学「叮！」音效 + 内置离线真人神经配音**
  - 3 套物理声学敲击钟声（**晶莹收款叮 / 金币清音 / 实体铜铃**），告别电子蜂鸣。
  - 3 套 100% 离线内置真人神经语音包（**晓晓 · 温柔女声 / 晓伊 · 灵动女声 / 云希 · 阳光男声**），采样级无缝拼接，三端统一自然播报：
    - 钻石模式：`[叮！音效] 我的世界到账 xx 钻石`
    - 人民币元模式：`[叮！音效] 我的世界到账 xx 元`
- **灵活的收益换算与自定义系数**
  - 钻石与人民币换算比例：`100 : 1`。
  - 默认换算后乘以系数 `0.3`，支持一键开关、滑块微调、快捷预设（`0.3` / `0.35` / `0.5` / `0.7` / `1.0`）以及精确小数输入。
- **多选指定模组 & 每隔 X 分钟区间统计**
  - 支持内置官方网页直连登录（`mcdev.webapp.163.com`）与 Cookie 快捷登录，以及免登录演示模式。
  - 自动拉取手游 PE、PE 联机大厅商业化作品与端游 PC 已上架作品，自动合并同作品普通销售与大厅内购流水。
  - 自由设置统计间隔（`1 ~ 1440` 分钟），仅统计该时间区间的新增钻石，自动处理北京时间 00:00 跨天重置。

## 轻量化体积

- **Windows 独立可执行文件**（Tauri v2 + Rust + WebView2）：约 **4.6 MB**
- **Android 安装包**（Capacitor + 原生插件）：约 **4.7 MB**
- **iOS 工程**（Capacitor + 原生 Swift 插件）：GitHub Actions 自动构建无签名 IPA

## 本地开发与构建

```bash
# 安装依赖
npm install

# 运行单元测试
npm test

# 浏览器预览开发模式
npm run dev

# 构建 Windows 桌面版
npm run tauri:build

# 同步并构建 Android APK
npm run cap:sync
cd android && ./gradlew assembleDebug

# 同步 iOS 工程（需 macOS + Xcode）
npm run build && npx cap sync ios
npx cap open ios
```

## 声明与开源协议

- 本项目为独立实现的第三方工具，与网易官方无关；所有接口请求均由客户端直连官方接口，不经过任何第三方服务器。
- 本项目基于 [MIT License](LICENSE) 开源。
