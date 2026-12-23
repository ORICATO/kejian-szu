# 课间示例数据

[community.json](community.json) 是课程样例的可读副本。它由全新的测试库初始化生成，按导出字段与本机 SQLite 逐行比对。实际启动由 [seed.js](../server/db/seed.js)、[english.js](../server/db/english.js) 和 [stories.js](../server/db/stories.js) 初始化。运行 `npm run db:seed` 可向空库写入示例，重复运行保留已有记录。

| 数据表 | 行数 | 说明 |
| --- | ---: | --- |
| users / demo_students | 12 / 3 | 虚构账号与英文示例映射，省略密码、恢复码和最近活动时间 |
| interests / follows | 19 / 17 | 兴趣与单向关注关系 |
| posts / post_tags | 58 / 99 | 55 条原创、3 条转发与话题关联。含 1 条好友可见和 1 条私密的虚构权限样例 |
| comments / likes | 53 / 60 | 模拟评论和点赞 |
| media / post_media | 58 / 49 | 9 个头像和 49 张照片，按 position 表示图集顺序 |

`posts.created_at` 为毫秒时间戳。新库的样例时间以启动时间为基准。`media.path` 相对于仓库根目录。照片使用已清除定位信息的 WebP 副本，对应缩略图以 `-small.webp` 结尾。实际页面通过权限校验后的媒体接口读取。原相机文件、运行期个人账号、访问历史与会话均未导出。
