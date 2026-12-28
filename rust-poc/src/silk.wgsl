// Drift Silk, Aurora palette with audio inputs set to zero.
@group(0) @binding(0) var<uniform> params: vec4f;
@vertex fn vs_main(@location(0) pos: vec3f) -> @builtin(position) vec4f {
    return vec4f(pos, 1.);
}
fn pal(v:f32) -> vec3f {
    let x = v * 3.;
    let a = mix(vec3f(4,8,22), vec3f(11,58,82), smoothstep(0.,1.,x));
    let b = mix(a, vec3f(34,192,138), smoothstep(1.,2.,x));
    return mix(b, vec3f(181,140,255), smoothstep(2.,3.,x)) / 255.;
}
@fragment fn fs_main(@builtin(position) pixel: vec4f) -> @location(0) vec4f {
    var q = (pixel.xy - params.xy * .5) * vec2f(1.35,-1.35) / params.y;
    let t = params.z * .12;
    for (var i=1; i<6; i++) {
        let fi = f32(i);
        q.x += .34 / fi * sin(fi*1.7*q.y+t+fi*1.3);
        q.y += .34 / fi * cos(fi*1.5*q.x+t*.8+fi*2.1);
    }
    let v = .5+.5*sin(q.x*1.8+q.y*2.1);
    let sheen = pow(.5+.5*sin((q.x-q.y)*5.+v*3.),6.);
    return vec4f((pal(.08+v*.62)+pal(.95)*sheen*.16)*(.75+.25*v),1.);
}
