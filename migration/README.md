# 从旧版 DSH Android 迁移到 deephand

仅适用于从 `com.dsh.android` 换到 `com.deephand.app`。已安装同包名新版的用户直接覆盖安装即可。请保留旧应用，直到核对完数据。

[下载迁移工具包](./DeepHand-迁移包-20261218.tar.gz?raw=1) · [查看导出脚本](./dsh-migrate-export.mjs) · [查看导入脚本](./dsh-migrate-import.mjs)

工具包 SHA-256 为 `14ad6f5a7840d6f5b39223a402fe3ce68716859fa0ce87f37ebfa660f8aa93cc`。

> **先保护好你的数据。** 工具包本身只含脚本和指南。运行后生成的备份和回滚快照没有加密，可能包含会话、附件、工作文件、登录凭据和 API Key。请勿上传、分享或放入云同步目录。只导入自己在本机生成的备份。导入会写入现有目录，文件同名时可能覆盖，请先单独备份新应用中的重要资料。

## 迁移步骤

1. 安装并打开一次 deephand，将上面的工具包下载到手机 Download 目录，解压到共享存储根目录。以下命令在对应应用可运行命令的「工作」会话中执行。若解压位置不同，请调整路径。
2. 在**旧应用**中运行导出。检查 `/sdcard/DeepHand-Migration/` 中生成的压缩包和同名 JSON 清单。默认包含附件，可在命令末尾加 `--no-attachments` 跳过。

```sh
node /sdcard/DeepHand-迁移包-20261218/dsh-migrate-export.mjs
```

3. 在 **deephand** 中先预览导入计划。默认使用最新备份。确认来源、文件名和清单正确，且校验通过再执行下一步。缺少清单时请重新导出。

```sh
node /sdcard/DeepHand-迁移包-20261218/dsh-migrate-import.mjs --dry-run
```

4. 在 **deephand** 中执行导入。

```sh
node /sdcard/DeepHand-迁移包-20261218/dsh-migrate-import.mjs
```

5. 强制停止 deephand 再打开，检查历史会话正文、附件和工作区文件。如果异常，请保留旧应用和备份，不要反复导入。确认无误后，移除共享存储中的导出包、清单和不再需要的 `pre-import-*` 快照。

## 适用范围

脚本针对 v4 会话日志，处理旧应用私有 HOME 中的配置、会话和已注册工作区。共享存储中的其他目录请在新应用里重新选择。不同内核或插件版本可能不兼容。原包指南提及的记忆管理页仅适用于另装相应插件的环境，当前 APK 未内置该插件。
