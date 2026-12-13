// Writes preview.html: prototype.html pinned to a 900px-tall screen (the inline preview can't size to the viewport).
const fs = require('fs'), path = require('path');
const src = fs.readFileSync(path.join(__dirname, 'prototype.html'), 'utf8');
const out = src
  .replace('html, body { margin: 0; height: 100%; overflow: hidden;', 'html, body { margin: 0; height: 900px; overflow: hidden;')
  .replace('#stage { position: fixed;', '#stage { position: absolute;')
  .replace('#panel { position: fixed;', '#panel { position: absolute;')
  .replace(/100vh/g, '900px')
  .replace('min(46vh, 440px)', '414px')
  .replace('<body>', '<body style="position:relative">')
  .replace('drawAll();\n</script>', `drawAll();\nsetView(${JSON.stringify(process.argv[2] || 'room')});\n</script>`);       // node make-preview.js door|quiet|small
fs.writeFileSync(path.join(__dirname, 'preview.html'), out);
