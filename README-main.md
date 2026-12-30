# 四川省执业药师继续教育 · 主脚本

适用于 `www.sclpa.cn` 与 `zyys.ihehang.com`，提供课程导航、视频播放控制、文章完成状态检测和 AI 答题辅助。支持 ScriptCat（脚本猫）和 Tampermonkey。

[![主脚本 近24小时安装](https://img.shields.io/badge/dynamic/json?url=https%3A%2F%2Fscriptcat.org%2Fapi%2Fv2%2Fscripts%2F3660&query=%24.data.today_install&label=%E8%BF%9124%E5%B0%8F%E6%97%B6%E5%AE%89%E8%A3%85&color=brightgreen&style=flat&cacheSeconds=300)](https://scriptcat.org/zh-CN/script-show-page/3660) [![主脚本 总安装](https://img.shields.io/badge/dynamic/json?url=https%3A%2F%2Fscriptcat.org%2Fapi%2Fv2%2Fscripts%2F3660&query=%24.data.total_install&label=%E6%80%BB%E5%AE%89%E8%A3%85&color=brightgreen&style=flat&cacheSeconds=300)](https://scriptcat.org/zh-CN/script-show-page/3660) [![主脚本 脚本猫版本](https://img.shields.io/badge/dynamic/json?url=https%3A%2F%2Fscriptcat.org%2Fapi%2Fv2%2Fscripts%2F3660&query=%24.data.script.version&label=%E8%84%9A%E6%9C%AC%E7%8C%AB%E7%89%88%E6%9C%AC&color=5967bf&style=flat&cacheSeconds=300)](https://scriptcat.org/zh-CN/script-show-page/3660)

[安装主脚本](https://raw.githubusercontent.com/Cooanyh/zhiyeyaoshi/main/zhiyeyaoshi.user.js) · [脚本猫发布页](https://scriptcat.org/zh-CN/script-show-page/3660) · [问题反馈](https://github.com/Cooanyh/zhiyeyaoshi/issues)

课程和考试流程适配 `zyys.ihehang.com`，入口为[四川省执业药师继续教育网站](https://www.sclpa.cn/Default.aspx)。

支持 H5 视频倍速、全能托管和考试失败纠错重试。学习进度和考试成绩以平台记录为准。

**如果进入的是 `sc.mtnet.com.cn`，请安装[金航联脚本](https://github.com/Cooanyh/zhiyeyaoshi/blob/main/README-jhl.md)。** 金航联版不支持有效的视频倍速，尚未同步全能托管、错题纠正与答案记忆等功能。两个脚本分别维护版本号，不能用版本数字大小判断功能领先程度。
**请注意高亮平台为本脚本适用** 
<img src="https://scriptcat.org/api/v2/resource/image/ypcGh6vXSUiophed" width="800" />

## 功能

- **课程导航**：提供专业课程、公需课视频、公需课文章及两类考试的快捷入口。
- **视频学习**：默认静音，支持自动播放、多章节切换，以及 1–16 倍速设置。
- **H5 倍速控制**：使用标准 HTML5 视频属性，在播放器加载、播放和重新挂载时应用所设倍率；后台暂停时尝试恢复播放。
- **公需课分类遍历**：查找未完成内容，当前分类处理结束后继续切换其他分类。
- **文章状态检测**：检测平台显示的完成进度，完成后返回列表继续处理。
- **AI 助手**：支持手动提问，以及考试页面的题目提取、答案选择和提交。
- **失败重试**：考试未通过时尝试提取错题并请求 AI 修正，保留已确认答案；无法读取复核页时，尝试根据上一轮题目与答案进行修正。
- **全能托管**：按固定顺序处理课程和考试，保存当前阶段，页面刷新或跳转后继续。
- **服务控制**：通过控制面板启停自动化服务，保存播放倍率、重试次数和 AI 配置。

## 安装

### 1. 安装脚本管理器

选择一个脚本管理器即可：

- [ScriptCat（脚本猫）](https://scriptcat.org/)：推荐使用。
- [Tampermonkey](https://www.tampermonkey.net/)：也可使用。

### 2. 安装对应脚本

- [GitHub：安装主脚本](https://raw.githubusercontent.com/Cooanyh/zhiyeyaoshi/main/zhiyeyaoshi.user.js)
- [脚本猫：主脚本发布页 #3660](https://scriptcat.org/zh-CN/script-show-page/3660)
- [Greasy Fork：主脚本发布页](https://greasyfork.org/zh-CN/scripts/540285)

点击安装链接，在脚本管理器中确认安装，然后刷新学习页面。若浏览器只显示源码，可将完整代码复制到脚本管理器新建的脚本中并保存。

安装后请确认脚本已启用，避免同时运行多个副本。

## 快速开始

1. 登录继续教育网站，进入对应学习平台。
2. 确认页面右下角出现“控制面板”，并检查服务状态。首次使用时，服务默认开启。
3. 在“设置”中调整视频倍速；需要 AI 功能时，填写 DeepSeek API Key 并点击“保存设置”，随后刷新页面。
4. 在“控制”中选择需要处理的课程或考试入口，或开启“全能托管”。
5. 留意课程进度、考试结果及页面提示；需要中止时，点击服务暂停按钮。

### 全能托管

处理顺序为：

```text
专业课视频 → 公需课视频 → 公需课文章 → 专业课考试 → 公需课考试
```

脚本在当前阶段没有待处理内容时进入下一阶段。阶段状态会保存在脚本管理器中；点击原有的课程或考试快捷导航会停止全能托管，切换到所选流程。

“处理完毕”可能包含重试耗尽后跳过的考试，不代表全部考试通过，请以平台记录为准。

## 配置

主脚本的常用配置位于控制面板的“设置”页，无需修改源码。

| 配置项 | 默认值 | 说明 |
| --- | --- | --- |
| 视频倍速 | 6.0 倍 | 可调范围 1–16 倍，步长 0.5；实际效果受播放器和浏览器影响 |
| 考试失败自动重试次数 | 3 次 | 可设为 0–5 次；达到上限后跳过该场并继续其他考试 |
| DeepSeek API Key | 未配置 | AI 提问和答题前需填写并保存 |
| 自动化服务 | 开启 | 在“控制”页切换，切换时会刷新页面 |

### AI 配置与数据

已保存的 Key 不会回填到页面输入框；输入新 Key 可替换，保存后清空输入框。密码遮罩不能隔离网站脚本，输入期间仍应只在信任的页面操作。

- 默认接口为 `https://api.deepseek.com/chat/completions`；默认模型为 `deepseek-v4-flash`，并关闭思考模式。模型是否可用取决于服务商和账号权限。
- API Key、播放倍率、重试次数及部分运行状态保存在脚本管理器的本地存储中。
- AI 功能会向配置的接口发送提问内容、题目、选项，以及纠错所需的答题信息。视频播放功能本身不需要 API Key。
- 不要将真实 API Key 写入源码、提交到仓库或附在反馈截图中。
- 如需更换服务商或模型，请参考[更换 AI 模型教程](https://p.kdocs.cn/s/HNQBR5RAACAEW)。

## 常见问题

### 控制面板没有出现

确认当前网站属于脚本匹配范围、脚本管理器及脚本已启用，然后刷新页面。进入金航联平台时，应安装对应的金航联脚本。若仍无面板，请在浏览器控制台查看报错并提交反馈。

### 视频仍然是 1 倍速

主脚本首次使用默认 6 倍速；已保存的倍速设置会保留，可在“设置”中调整。若设置后仍被还原，检查是否同时启用了其他倍速脚本。金航联脚本目前不支持视频倍速。

### 切换到后台后视频停止

脚本会尝试恢复后台播放，但浏览器的自动播放限制、标签页节流、休眠和平台行为仍可能影响播放。建议保持学习页面在前台，并观察平台实际记录的进度。

### 文章阅读时长没有加速

当前主脚本没有启用全局计时加速。文章流程等待平台显示完成状态，不保证缩短阅读时长，也不会因调整视频倍速而自动加速文章计时。

### 考试未通过会怎样

默认最多自动重试 3 次。达到上限、关闭重试或纠错请求失败时，脚本会记录失败场次并尝试继续其他考试，最后提示失败情况。重试次数设为 **0** 表示关闭自动重试，当前实现会跳过失败场次继续处理；平台也可能要求重新学习课程。

AI 答案可能出错，自动纠错不保证通过考试。请核对平台结果，并按平台要求处理未通过的场次。

### API Key 已保存，但 AI 请求失败

确认 Key 有效、账号可使用当前配置的模型、接口地址正确，并查看控制台或 AI 面板的错误提示。反馈时请隐藏 Key 和个人信息。

## 本次更新：1.3.8

- AI 回答与错误信息按纯文本显示，避免 HTML 注入。
- 首次使用默认 6 倍速，保留已有配置；保存的 API Key 不再回填页面输入框。

## 之前更新：1.3.7

### 修复

- 调整 H5 视频倍速应用方式，处理播放器将倍率恢复为 1 倍的情况。
- 调整后台播放处理，尝试恢复后台暂停的视频。

### 更新

- 增加考试失败后的错题修正、答案记忆、有限次数重试和失败场次汇总。
- 增加全能托管，按课程与考试顺序推进，并保存当前阶段。
- 增加公需课分类遍历和考试重试次数设置。

## 问题反馈

通过 [GitHub Issues](https://github.com/Cooanyh/zhiyeyaoshi/issues) 反馈问题，建议附上：

- 使用的脚本名称、版本、浏览器和脚本管理器版本。
- 所在平台、页面类型、复现步骤，以及预期和实际结果。
- 隐藏个人信息后的截图或控制台报错。请勿提供密码、API Key、Cookie 或登录凭据。

## 赞助支持

本脚本永久免费开源、所有功能无任何限制。如果它帮你节省了时间，或者希望支持持续的平台改版适配与维护，欢迎自愿支持：

- [请作者喝杯咖啡（微信赞赏码 / 支付宝）](https://static.coren.xin/donate/zhiyeyaoshi/index.html)
- 也可以通过点个 [GitHub Star](https://github.com/Cooanyh/zhiyeyaoshi) 或在 [ScriptCat 发布页 (#3660)](https://scriptcat.org/zh-CN/script-show-page/3660) 写条好评支持项目。

## 使用边界与许可

本项目用于个人学习和网页自动化研究，与学习平台无隶属关系。使用时请遵守平台规则，核验自动化结果，不用于未授权访问、恶意请求或其他违规用途。

自 1.2.13 起采用 [CC BY-NC-SA 4.0](https://github.com/Cooanyh/zhiyeyaoshi/blob/main/LICENSE)：使用和修改需署名，禁止商业使用，衍生作品须以相同许可分享。更早版本的许可请查看对应历史版本。
