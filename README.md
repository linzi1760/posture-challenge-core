# Posture Challenge Core · 坐姿挑战营核心

The JavaScript logic that powers the Windows app's posture reminders: set a personal reference position, compare later landmark frames, and wait for a sustained change before reminding the user.

坐姿挑战营 Windows 应用的核心判定逻辑：校准个人参考位置、比较后续关键点位置，并在偏离持续达到阈值时发出提醒。

## Run the tests · 运行测试

Requires Node.js; tested with 24.24.0. No npm install or webcam required. The tests use synthetic landmarks. / 需要 Node.js，已在 24.24.0 验证。不用安装依赖或开启摄像头，测试使用模拟关键点。

```sh
node tests/postureEngine.test.mjs
node --test tests/observation.test.mjs
```

The tests cover calibration, forward lean, brief movements, missing frames, and recovery. / 测试覆盖校准、前倾、短暂动作、丢帧和恢复。

## Scope · 开源范围

This repo contains two core JavaScript modules and their tests, not the full desktop app. The Windows UI, installer, camera integration and third-party model files are not included. It is for everyday posture reminders, not for diagnosis or treatment.

本仓库包含两个 JavaScript 核心模块及测试，不含完整 Windows 应用、界面、安装包、摄像头接入和第三方模型。仅用于日常提醒，不作诊断或治疗用途。

## Feedback · 反馈

If the behavior feels unexpected, open an issue with the expected and actual results. A synthetic reproduction is ideal. Please don't attach camera footage or personal data. If you find the core useful, a ⭐ is appreciated.

如遇不符合预期的判断，欢迎提交 Issue，写清预期和实际结果，最好用模拟输入复现。请不要上传摄像头画面或个人数据。如果对你有用，欢迎点个 Star。

## License · 许可证

[MIT](LICENSE), for this repository's contents only. / 仅适用于本仓库内容。
