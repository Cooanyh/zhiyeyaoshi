# 四川省执业药师继续教育脚本

本仓库维护两个平台的独立用户脚本，支持 ScriptCat（脚本猫）和 Tampermonkey。请按实际进入的学习平台选择安装，详细教程分别维护在各自的说明文档中。

> [!TIP]
> ### 📱 手机党专属福利：「易药师」Android 独立 App 现已发布！
> 无需安装浏览器扩展、无需电脑挂机，内置 **全能自动托管 · 本地题库+AI联网答题 · 离线刷题 · 多账号切换 · 后台保活 · 学时PDF导出**。
>
> [![立即下载易药师](https://img.shields.io/badge/🌿_点击前往_易药师官方下载页-v0.1.0_正式版-059669?style=for-the-badge&logo=android&logoColor=white)](https://static.coren.xin/software/yipharm/index.html)
> [![APK直链](https://img.shields.io/badge/⚡_APK_高速直链下载-Android_8.0+-10B981?style=for-the-badge)](https://static.coren.xin/software/update/yipharm/yipharm-v0.1.0.apk)

**主脚本**

[![主脚本 近24小时安装](https://img.shields.io/badge/dynamic/json?url=https%3A%2F%2Fscriptcat.org%2Fapi%2Fv2%2Fscripts%2F3660&query=%24.data.today_install&label=%E8%BF%9124%E5%B0%8F%E6%97%B6%E5%AE%89%E8%A3%85&color=brightgreen&style=flat&cacheSeconds=300)](https://scriptcat.org/zh-CN/script-show-page/3660) [![主脚本 总安装](https://img.shields.io/badge/dynamic/json?url=https%3A%2F%2Fscriptcat.org%2Fapi%2Fv2%2Fscripts%2F3660&query=%24.data.total_install&label=%E6%80%BB%E5%AE%89%E8%A3%85&color=brightgreen&style=flat&cacheSeconds=300)](https://scriptcat.org/zh-CN/script-show-page/3660) [![主脚本 脚本猫版本](https://img.shields.io/badge/dynamic/json?url=https%3A%2F%2Fscriptcat.org%2Fapi%2Fv2%2Fscripts%2F3660&query=%24.data.script.version&label=%E8%84%9A%E6%9C%AC%E7%8C%AB%E7%89%88%E6%9C%AC&color=5967bf&style=flat&cacheSeconds=300)](https://scriptcat.org/zh-CN/script-show-page/3660)

**金航联脚本**

[![金航联脚本 近24小时安装](https://img.shields.io/badge/dynamic/json?url=https%3A%2F%2Fscriptcat.org%2Fapi%2Fv2%2Fscripts%2F3827&query=%24.data.today_install&label=%E8%BF%9124%E5%B0%8F%E6%97%B6%E5%AE%89%E8%A3%85&color=brightgreen&style=flat&cacheSeconds=300)](https://scriptcat.org/zh-CN/script-show-page/3827) [![金航联脚本 总安装](https://img.shields.io/badge/dynamic/json?url=https%3A%2F%2Fscriptcat.org%2Fapi%2Fv2%2Fscripts%2F3827&query=%24.data.total_install&label=%E6%80%BB%E5%AE%89%E8%A3%85&color=brightgreen&style=flat&cacheSeconds=300)](https://scriptcat.org/zh-CN/script-show-page/3827) [![金航联脚本 脚本猫版本](https://img.shields.io/badge/dynamic/json?url=https%3A%2F%2Fscriptcat.org%2Fapi%2Fv2%2Fscripts%2F3827&query=%24.data.script.version&label=%E8%84%9A%E6%9C%AC%E7%8C%AB%E7%89%88%E6%9C%AC&color=5967bf&style=flat&cacheSeconds=300)](https://scriptcat.org/zh-CN/script-show-page/3827)

## 选择脚本

| 脚本 | 适用网站 | 独立说明 | 安装 |
| --- | --- | --- | --- |
| 主脚本 | `www.sclpa.cn`、`zyys.ihehang.com` | [主脚本 README](https://github.com/Cooanyh/zhiyeyaoshi/blob/main/README-main.md) | [GitHub](https://raw.githubusercontent.com/Cooanyh/zhiyeyaoshi/main/zhiyeyaoshi.user.js) · [脚本猫](https://scriptcat.org/zh-CN/script-show-page/3660) · [Greasy Fork](https://greasyfork.org/zh-CN/scripts/540285) |
| 主脚本 Beta 1.4.0-beta.5 | `www.sclpa.cn`、`zyys.ihehang.com` | [测试版说明](https://github.com/Cooanyh/zhiyeyaoshi/blob/beta/1.4.0-beta.5/README-beta.md) | [安装测试版](https://raw.githubusercontent.com/Cooanyh/zhiyeyaoshi/beta/1.4.0-beta.5/zhiyeyaoshi-beta.user.js) |
| 金航联脚本 | `sc.mtnet.com.cn` | [金航联 README](https://github.com/Cooanyh/zhiyeyaoshi/blob/main/README-jhl.md) | [GitHub](https://raw.githubusercontent.com/Cooanyh/zhiyeyaoshi/main/JHL-zyys.user.js) · [脚本猫](https://scriptcat.org/zh-CN/script-show-page/3827) |

## 两脚本功能对比

**金航联版目前保留基础课程与 AI 考试辅助，尚未同步主脚本 1.4.1 的全能托管、多模型与本地题库流程。** 两个脚本分别维护版本号，金航联版的 1.5.2 不代表功能比主脚本 1.4.1 更新或更完整。

| 功能 | 主脚本 1.4.1 | 金航联版 1.5.2 |
| --- | --- | --- |
| 视频与文章倍速 | 支持 1–16 倍设置（首次默认 6 倍），包含 H5 倍速保护与公需文章计时加速 | 倍速不可用；面板中的倍率设置不代表实际生效 |
| 视频静音与后台保活 | 支持静音、后台任务锁/屏幕唤醒锁及可选切屏监听拦截 | 支持静音，包含旧版后台防暂停处理 |
| 课程与考试快捷导航 | 专业课、公需视频、公需文章及两类考试 | 专业课、公需视频及两类考试，无独立文章入口 |
| 全能托管 | 按五个阶段推进并保存阶段状态，完成后桌面通知提醒 | 未实现，需分别选择任务入口 |
| 公需课分类遍历 | 包含分类切换与未完成内容遍历 | 未实现主脚本的分类遍历流程 |
| AI 答题与多服务商 | 支持多服务商（DeepSeek/OpenAI/Gemini/硅基流动/火山方舟/Anthropic/自定义）及「题库 + AI / 仅 AI / 仅题库」通道 | 支持题目提取、答案填写与交卷，提供手动确认及可选自动模式 |
| 考试失败纠错与联网检索 | 支持提取错题、可选错题重试联网检索及历轮错答辅助判断 | 未实现 |
| 本地题库与错答持久化 | 可选自动记录、JSON/ZIP 导入导出、跨场去重与错答持久化 | 未实现 |
| 重试上限与失败场次汇总 | 可配置重试次数（0–3 次），连续异常自动跳过并汇总提示 | 未实现 |

金航联版的自动模式会在交卷后返回列表，但没有主脚本的考试结果识别与纠错重试流程。未通过的考试需要自行核对并按平台要求处理，不能把“自动交卷”视为“自动通过”。

如果可以选择学习平台，并且需要上述新增功能，优先考虑主脚本适配的平台；已经使用金航联平台的用户应安装金航联脚本。主脚本不能直接替代金航联版，两个平台的页面结构和流程不同。

安装后请确认脚本已启用，避免同时运行多个副本。

## 问题反馈

通过 [GitHub Issues](https://github.com/Cooanyh/zhiyeyaoshi/issues) 反馈，注明脚本名称、版本、浏览器、脚本管理器及复现步骤。请隐藏密码、API Key、Cookie 和个人信息。

## 赞助支持

本脚本永久免费开源、所有功能无任何限制。如果它帮你节省了时间，或者希望支持持续的平台改版适配与维护，欢迎自愿支持：

<div align="center">
<table>
  <tr>
    <td align="center">
      <img src="https://static.coren.xin/donate/wechat.jpg" width="200" alt="微信赞赏码" /><br />
      <b>微信赞赏码（推荐）</b>
    </td>
    <td align="center">
      <img src="https://static.coren.xin/donate/alipay.jpg" width="200" alt="支付宝收款码" /><br />
      <b>支付宝收款码</b>
    </td>
  </tr>
</table>
</div>

- [请作者喝杯咖啡 · 独立赞赏页](https://static.coren.xin/donate/zhiyeyaoshi/index.html)（支持移动端切换与点击放大）
- 也可以通过点个 [GitHub Star](https://github.com/Cooanyh/zhiyeyaoshi) 或在 [ScriptCat 发布页 (#3660)](https://scriptcat.org/zh-CN/script-show-page/3660) 写条好评支持项目。

## 使用边界与许可

用于个人学习及网页自动化研究，与学习平台无隶属关系。请遵守平台规则，核验自动化结果，不用于未授权访问或恶意请求。

自 1.2.13 起采用 [CC BY-NC-SA 4.0](https://github.com/Cooanyh/zhiyeyaoshi/blob/main/LICENSE)：使用和修改需署名，禁止商业使用，衍生作品须以相同许可分享。更早版本请查看对应历史许可。
