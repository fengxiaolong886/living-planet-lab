# AI 生命星球

在项目根目录运行以下命令。构建使用 Node.js 22 或更新版本，预览使用 Python 3 标准库。

```sh
node work/cloud-build.mjs
node work/check-world.cjs
node work/check-ecology.cjs
node work/check-training.cjs
node work/check-training-experiment.cjs
python3 work/check-training-notebook.py
python3 -m http.server 3000 --bind 0.0.0.0 --directory dist
```

预览只提供 `dist/` 内的网页。Notebook 与它依赖的网页副本在 `outputs/`。浏览器端测试位于 `work/check-*.py`，需要 Python Playwright 与 Chrome。星球、训练与续训进度仍由当前站点的浏览器本地存储保存，迁移包包含项目文件。

在 Codex Cloud 中使用可用的 HTTP 预览端口，优先使用已配置且空闲的 3000。后续开发可把这一目录放在自己的私有 Git 仓库中，并为 Codex Cloud 环境配置该仓库。
