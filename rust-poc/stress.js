// Run the same Silk program at larger resolutions in offscreen RGBA8 targets.
async function stress() {
  const ext=gl.getExtension('WEBGL_debug_renderer_info')
  console.log("GPU",gl.getParameter(ext?ext.UNMASKED_RENDERER_WEBGL:gl.RENDERER))
  const [vs,fs]=[gl.VERTEX_SHADER,gl.FRAGMENT_SHADER].map(type=>
    gl.getShaderSource(gl.getAttachedShaders(program).find(s=>gl.getShaderParameter(s,gl.SHADER_TYPE)===type)))
  const separate=location.search==='?separate'
  const tests=separate?[
    ['3x4K-heavy',2160,50,3,false],['3x4K-paced',2160,50,3,true]
  ]:[
    ['1080p',1080,5,24,false],['4K',2160,5,24,false],
    ['4K-heavy',2160,50,6,false],['3x4K-60',2160,50,3,true]
  ]
  for(const [name,h,loops,count,capped] of tests){
    const w=h*16/9, p=gl.createProgram()
    const frag=separate?fs.replace('i<6','i<51').replace('uniform float seconds;', 'uniform float seconds; uniform vec2 res;')
      .replace('vec2(640,360)','(res*.5)').replace('/720.','/res.y'):fs.replace('i<6','i<'+(loops+1))
      .replace('vec2(640,360)','vec2('+w/2+','+h/2+')').replace('/720.','/'+h+'.')
    for(const [type,src] of [[gl.VERTEX_SHADER,vs],[gl.FRAGMENT_SHADER,frag]]){
      const s=gl.createShader(type)
      gl.shaderSource(s,src)
      gl.compileShader(s)
      if(!gl.getShaderParameter(s,gl.COMPILE_STATUS))throw Error(gl.getShaderInfoLog(s))
      gl.attachShader(p,s)
    }
    gl.linkProgram(p)
    if(!gl.getProgramParameter(p,gl.LINK_STATUS))throw Error(gl.getProgramInfoLog(p))
    gl.useProgram(p)
    gl.viewport(0,0,w,h)
    const time=gl.getUniformLocation(p,'seconds')
    if(separate)gl.uniform2f(gl.getUniformLocation(p,'res'),w,h)
    const targets=Array.from({length:capped||separate?3:1},()=>{
      const fb=gl.createFramebuffer(), tex=gl.createTexture()
      gl.bindTexture(gl.TEXTURE_2D,tex)
      gl.texStorage2D(gl.TEXTURE_2D,1,gl.RGBA8,w,h)
      gl.bindFramebuffer(gl.FRAMEBUFFER,fb)
      gl.framebufferTexture2D(gl.FRAMEBUFFER,gl.COLOR_ATTACHMENT0,gl.TEXTURE_2D,tex,0)
      if(gl.checkFramebufferStatus(gl.FRAMEBUFFER)!==gl.FRAMEBUFFER_COMPLETE)throw Error('incomplete')
      return {tex,fb}
    })
    const pixel=new Uint8Array(4)
    function batch(t){
      gl.uniform1f(time,t)
      for(let i=0;i<count;i++){
        if(capped||separate)gl.bindFramebuffer(gl.FRAMEBUFFER,targets[i].fb)
        gl.drawArrays(gl.TRIANGLES,0,3)
      }
      gl.readPixels(w/2,h/2,1,1,gl.RGBA,gl.UNSIGNED_BYTE,pixel)
    }
    batch(0)
    const check=Array.from(pixel)
    for(const seconds of [2,5]){
      const begin=Date.now(), start=performance.now(), times=[]
      while(performance.now()-start<seconds*1000){
        const now=performance.now()
        batch(times.length/60)
        times.push(performance.now()-now)
        if(capped){
          const delay=start+times.length*1000/60-performance.now()
          if(delay>0)await new Promise(r=>setTimeout(r,delay))
        }
      }
      const elapsed=(performance.now()-start)/1000, end=Date.now()
      if(gl.getError()!==gl.NO_ERROR||gl.isContextLost())throw Error('WebGL error')
      times.sort((a,b)=>a-b)
      if(seconds>2) console.log('RESULT',name,begin,end,times.length*count,elapsed.toFixed(4),times[Math.floor(times.length*.95)].toFixed(4),JSON.stringify(check))
    }
    for(const {fb,tex} of targets){gl.deleteFramebuffer(fb);gl.deleteTexture(tex)}
    gl.deleteProgram(p)
  }
}
stress().then(()=>console.log('COMPLETE')).catch(e=>console.error('FAILED',String(e)))
