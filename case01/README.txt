本目录由 scripts/build-demo-static.mjs 生成，可直接放到 GitHub Pages。
本地预览：npx --yes serve -p 4173 demo-static
顾客端 / ，后台 /admin/ 。数据只存在访问者自己的浏览器里。不要用 serve -s（会把 /admin/ 重写成根页面）。
