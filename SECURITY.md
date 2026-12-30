# 安全说明

发现安全问题，请不要直接开公开 Issue。用 GitHub 仓库页面的
Security → Report a vulnerability 私下报告，并写清复现步骤。

本服务会抓取用户提交的链接，服务端已做这些防护：

- 只允许 http / https，拦截 localhost 和内网 IP 段（含跳转后的地址）。
- 解析和下载接口限流，页面和文件大小有上限。
- 不保存用户提交的链接和下载内容。

公开部署时建议再加一层反向代理限流，并按需调小 `MAX_DOWNLOAD_MB`。
