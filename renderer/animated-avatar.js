// ImageDecoder composites GIF disposal and transparency. Encode each cropped frame
// with Chromium, then wrap its image chunks in an animated WebP (RIFF).
(() => {
  const bytes = (...values) => new Uint8Array(values);
  const u24 = n => bytes(n, n >> 8, n >> 16);
  const chunk = (name, body) => {
    const size = body.size;
    return new Blob([name, u24(size), bytes(size >> 24), body, new Uint8Array(size % 2)]);
  };
  async function imageChunks(canvas, quality) {
    const blob = await canvas.convertToBlob({ type: 'image/webp', quality });
    const data = new DataView(await blob.arrayBuffer());
    // Transparent frames can carry a still-image VP8X header. Only ALPH
    // and the VP8/VP8L bitstream belong inside the animation frame.
    const chunks = [];
    for (let i = 12; i + 8 <= data.byteLength;) {
      const tag = data.getUint32(i), size = data.getUint32(i + 4, true);
      const end = i + 8 + size + size % 2;
      if (tag === 0x414c5048 || tag === 0x56503820 || tag === 0x5650384c) chunks.push(blob.slice(i, end));
      i = end;
    }
    if (!chunks.length) throw Error('WebP encoding failed');
    return new Blob(chunks);
  }
  async function encode(frames, size, quality, stride, signal) {
    const dim = u24(size - 1);
    const parts = ['WEBP', chunk('VP8X', new Blob([bytes(0x12, 0, 0, 0), dim, dim])),
      chunk('ANIM', new Blob([new Uint8Array(6)]))]; // transparent canvas, repeat forever
    const canvas = new OffscreenCanvas(size, size), ctx = canvas.getContext('2d');
    ctx.imageSmoothingQuality = 'high';
    let length = 44;
    for (let i = 0; i < frames.length; i += stride) {
      signal.throwIfAborted();
      let duration = 0;
      for (let j = i, end = Math.min(frames.length, i + stride); j < end; j++) duration += frames[j].ms;
      ctx.clearRect(0, 0, size, size);
      ctx.drawImage(frames[i].canvas, 0, 0, size, size);
      const frame = chunk('ANMF', new Blob([new Uint8Array(6), dim, dim, u24(duration), bytes(2), await imageChunks(canvas, quality)]));
      length += frame.size;
      if (length > 142000) return null; // leave room for base64 and the data URL prefix
      parts.push(frame);
    }
    const file = chunk('RIFF', new Blob(parts));
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result);
      reader.onerror = () => reject(reader.error);
      reader.readAsDataURL(file.slice(0, file.size, 'image/webp'));
    });
  }

  async function open(file) {
    if (!/^GIF8[79]a$/.test(await file.slice(0, 6).text())) return null;
    if (file.size > 24 * 1024 * 1024) throw Error('Choose a GIF under 24 MB.');
    const decoder = new ImageDecoder({ type: 'image/gif', data: await file.arrayBuffer() });
    try {
      await decoder.tracks.ready;
      const count = decoder.tracks.selectedTrack.frameCount;
      if (count < 2) { decoder.close(); return null; }
      const header = new DataView(await file.slice(6, 10).arrayBuffer());
      const width = header.getUint16(0, true), height = header.getUint16(2, true);
      if (count > 300 || width * height * count > 160000000) throw Error('Choose a shorter or smaller GIF.');
      const controller = new AbortController();
      let timer, index = 0, saving = false;
      const preview = new OffscreenCanvas(width, height), ctx = preview.getContext('2d');
      ctx.globalCompositeOperation = 'copy';
      async function play(draw, onError) {
        if (saving || controller.signal.aborted) return;
        const { image } = await decoder.decode({ frameIndex: index });
        const ms = image.duration / 1000 || 100;
        ctx.drawImage(image, 0, 0);
        image.close();
        if (saving || controller.signal.aborted) return;
        draw(preview);
        index = (index + 1) % count;
        timer = setTimeout(() => play(draw, onError).catch(onError), ms);
      }
      async function save(x, y, side) {
        saving = true;
        clearTimeout(timer);
        const frames = [];
        try {
          for (let i = 0; i < count; i++) {
            controller.signal.throwIfAborted();
            const { image } = await decoder.decode({ frameIndex: i });
            const canvas = new OffscreenCanvas(128, 128), g = canvas.getContext('2d');
            g.imageSmoothingQuality = 'high';
            g.drawImage(image, x, y, side, side, 0, 0, 128, 128);
            frames.push({ canvas, ms: Math.round(image.duration / 1000) || 100 });
            image.close();
          }
          // Keep the whole loop, reducing detail and then frame rate to fit a room message.
          for (const [size, quality, maxFrames] of [[128, .8, 300], [96, .7, 150], [96, .6, 75], [80, .5, 40], [64, .45, 20]]) {
            const data = await encode(frames, size, quality, Math.ceil(count / maxFrames), controller.signal);
            if (data) return data;
          }
          throw Error('GIF too large');
        } finally {
          for (const f of frames) f.canvas.width = f.canvas.height = 0;
          frames.length = 0;
        }
      }
      return { play, save, close() { controller.abort(); clearTimeout(timer); decoder.close(); } };
    } catch (err) { decoder.close(); throw err; }
  }
  window.driftAvatar = { open };
})();
