use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};
use wgpu::*;
fn millis() -> u128 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap()
        .as_millis()
}
fn main() {
    let backend = if std::env::args().any(|v| v == "--vulkan") {
        Backends::VULKAN
    } else {
        Backends::DX12
    };
    let instance = Instance::new(InstanceDescriptor {
        backends: backend,
        ..InstanceDescriptor::new_without_display_handle()
    });
    let a = pollster::block_on(instance.request_adapter(&Default::default())).unwrap();
    println!("GPU {:?} {:?}", a.get_info().name, a.get_info().backend);
    let (d, q) = pollster::block_on(a.request_device(&Default::default())).unwrap();
    let separate = std::env::args().any(|s| s == "--separate");
    let tests = [
        ("1080p", 1080, 5, 24, false),
        ("4K", 2160, 5, 24, false),
        ("4K-heavy", 2160, 50, 6, false),
        ("3x4K-60", 2160, 50, 3, true),
    ];
    let control = [
        ("3x4K-heavy", 2160, 50, 3, false),
        ("3x4K-paced", 2160, 50, 3, true),
    ];
    for &(name, h, loops, count, capped) in if separate { &control[..] } else { &tests[..] } {
        let w = h * 16 / 9;
        let source = include_str!("../silk.wgsl")
            .replace("i<6", &format!("i<{}", loops + 1))
            .replace("@location(0) pos: vec3f", "@builtin(vertex_index) i:u32")
            .replace(
                "return vec4f(pos, 1.);",
                "return vec4f(vec2f(f32((i<<1u)&2u),f32(i&2u))*2.-1.,0.,1.);",
            );
        let module = d.create_shader_module(ShaderModuleDescriptor {
            label: None,
            source: ShaderSource::Wgsl(source.into()),
        });
        let p = d.create_render_pipeline(&RenderPipelineDescriptor {
            label: None,
            layout: None,
            vertex: VertexState {
                module: &module,
                entry_point: Some("vs_main"),
                buffers: &[],
                compilation_options: Default::default(),
            },
            fragment: Some(FragmentState {
                module: &module,
                entry_point: Some("fs_main"),
                targets: &[Some(TextureFormat::Rgba8Unorm.into())],
                compilation_options: Default::default(),
            }),
            primitive: Default::default(),
            depth_stencil: None,
            multisample: Default::default(),
            multiview_mask: None,
            cache: None,
        });
        let uniform = d.create_buffer(&BufferDescriptor {
            label: None,
            size: 16,
            usage: BufferUsages::UNIFORM | BufferUsages::COPY_DST,
            mapped_at_creation: false,
        });
        let group = d.create_bind_group(&BindGroupDescriptor {
            label: None,
            layout: &p.get_bind_group_layout(0),
            entries: &[BindGroupEntry {
                binding: 0,
                resource: uniform.as_entire_binding(),
            }],
        });
        let textures: Vec<_> = (0..if capped || separate { 3 } else { 1 })
            .map(|_| {
                d.create_texture(&TextureDescriptor {
                    label: None,
                    size: Extent3d {
                        width: w,
                        height: h,
                        depth_or_array_layers: 1,
                    },
                    mip_level_count: 1,
                    sample_count: 1,
                    dimension: TextureDimension::D2,
                    format: TextureFormat::Rgba8Unorm,
                    usage: TextureUsages::RENDER_ATTACHMENT | TextureUsages::COPY_SRC,
                    view_formats: &[],
                })
            })
            .collect();
        let views: Vec<_> = textures
            .iter()
            .map(|t| t.create_view(&Default::default()))
            .collect();
        let buf = d.create_buffer(&BufferDescriptor {
            label: None,
            size: 4,
            usage: BufferUsages::COPY_DST | BufferUsages::MAP_READ,
            mapped_at_creation: false,
        });
        let batch = |time: f32| {
            q.write_buffer(
                &uniform,
                0,
                bytemuck::cast_slice(&[w as f32, h as f32, time, 0.]),
            );
            let mut enc = d.create_command_encoder(&Default::default());
            for i in 0..count {
                let mut pass = enc.begin_render_pass(&RenderPassDescriptor {
                    color_attachments: &[Some(RenderPassColorAttachment {
                        view: &views[i % views.len()],
                        resolve_target: None,
                        ops: Operations {
                            load: LoadOp::Load,
                            store: StoreOp::Store,
                        },
                        depth_slice: None,
                    })],
                    ..Default::default()
                });
                pass.set_pipeline(&p);
                pass.set_bind_group(0, &group, &[]);
                pass.draw(0..3, 0..1);
            }
            enc.copy_texture_to_buffer(
                TexelCopyTextureInfo {
                    origin: Origin3d {
                        x: w / 2,
                        y: h / 2 - 1,
                        z: 0,
                    },
                    ..textures.last().unwrap().as_image_copy()
                },
                TexelCopyBufferInfo {
                    buffer: &buf,
                    layout: Default::default(),
                },
                Extent3d {
                    width: 1,
                    height: 1,
                    depth_or_array_layers: 1,
                },
            );
            let idx = q.submit([enc.finish()]);
            buf.slice(..).map_async(MapMode::Read, |r| r.unwrap());
            d.poll(PollType::Wait {
                submission_index: Some(idx),
                timeout: None,
            })
            .unwrap();
            let pixel: [u8; 4] = buf.slice(..).get_mapped_range().unwrap()[..]
                .try_into()
                .unwrap();
            buf.unmap();
            pixel
        };
        let pixel = batch(0.);
        for seconds in [2., 5.] {
            let begin = millis();
            let start = Instant::now();
            let mut times = vec![];
            while start.elapsed().as_secs_f64() < seconds {
                let now = Instant::now();
                batch(times.len() as f32 / 60.);
                times.push(now.elapsed().as_secs_f64() * 1000.);
                if capped {
                    std::thread::sleep(
                        Duration::from_secs_f64(times.len() as f64 / 60.)
                            .saturating_sub(start.elapsed()),
                    );
                }
            }
            let elapsed = start.elapsed().as_secs_f64();
            let end = millis();
            if seconds > 2. {
                times.sort_by(f64::total_cmp);
                println!(
                    "RESULT {name} {begin} {end} {} {:.4} {:.4} {:?}",
                    times.len() * count,
                    elapsed,
                    times[times.len() * 95 / 100],
                    pixel
                );
            }
        }
    }
}
