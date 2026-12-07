本目录由 scripts/build-demo-static.mjs 生成，可直接放到 GitHub Pages。
本地预览：npx --yes serve -l 4173 demo-static
顾客端 / ，后台 /admin/ 。打开 /admin 或 /admin/index.html 会跳到 /admin/（子路径同样）。不要用 serve -s。
数据只存在访问者自己的浏览器里。
