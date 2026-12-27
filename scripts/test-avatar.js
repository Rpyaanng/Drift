// Exercise the actual file picker, cropper, identity store and animated WebP decoder.
exports.check = async function checkAvatar() {
  const $ = s => document.querySelector(s);
  const wait = async pred => {
    for (let i = 0; i < 100; i++) {
      if (pred()) return;
      await new Promise(r => setTimeout(r, 30));
    }
    throw Error('Avatar did not load: ' + pred + JSON.stringify([$('#panel').className, $('#meFace').innerHTML.slice(0,200), (await window.drift.chat('info')).me.av, $('#toast')?.textContent, $('#meCropSave').textContent]));
  };
  // Two solid frames, red for 120 ms then blue for 240 ms.
  const raw = atob('R0lGODlhCAAIAIEAAP8AAAAAAAAAAAAAACH/C05FVFNDQVBFMi4wAwEAAAAh+QQADAAAACwAAAAACAAIAAAIDwABCBxIsKDBgwgTKkwYEAAh+QQBGAABACwAAAAACAAIAIEAAP8AAAAAAAAAAAAIDwABCBxIsKDBgwgTKkwYEAA7');
  // Repeat the two image blocks so the encoded profile exceeds the old IPC limit.
  const start = raw.indexOf('\x21\xf9');
  const gif = raw.slice(0, start) + raw.slice(start, -1).repeat(65) + ';';
  const transfer = new DataTransfer();
  transfer.items.add(new File([Uint8Array.from(gif, c => c.charCodeAt(0))], 'loop.gif', { type: 'image/gif' }));
  const input = $('#meFaceFile');
  input.files = transfer.files;
  input.dispatchEvent(new Event('change'));
  await wait(() => !$('#meCrop').hidden);
  const canvas = $('#meCropCanvas'), ctx = canvas.getContext('2d');
  const sample = () => ctx.getImageData(canvas.width / 2, canvas.height / 2, 1, 1).data;
  await wait(() => sample()[2] > 200);
  $('#meCropRange').value = 2;
  $('#meCropRange').dispatchEvent(new Event('input'));
  $('#meCropSave').click();
  await wait(() => $('#meFace img')?.complete && $('#meFace img').naturalWidth);
  const src = $('#meFace img').src;
  const decoder = new ImageDecoder({ type: 'image/webp', data: Uint8Array.from(atob(src.split(',')[1]), c => c.charCodeAt(0)) });
  await decoder.tracks.ready;
  if (src.length <= 20000 || decoder.tracks.selectedTrack.frameCount !== 130) throw Error('Lost GIF frames');
  for (const frameIndex of [0, 1]) {
    const { image } = await decoder.decode({ frameIndex });
    ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
    if (sample()[frameIndex * 2] < 200 || image.duration !== (frameIndex + 1) * 120000) throw Error('Changed GIF colour or timing');
    image.close();
  }
  decoder.close();
  $('#meFaceDrop').click();
  await wait(() => !$('#meFace img'));
};
