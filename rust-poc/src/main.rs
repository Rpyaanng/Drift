mod webrender;

use cef::{args::Args, *};
use std::{cell::RefCell, process::ExitCode, sync::Arc, thread::sleep, time::Duration};
use wgpu::{Backends, CurrentSurfaceTexture, util::DeviceExt};
use winit::{
    application::ApplicationHandler,
    event::WindowEvent,
    event_loop::{ActiveEventLoop, ControlFlow, EventLoop},
    platform::pump_events::{EventLoopExtPumpEvents, PumpStatus},
    window::{Window, WindowAttributes, WindowId},
};

use crate::webrender::{
    ClientBuilder, OsrApp, OsrRenderHandler, OsrRequestContextHandler,
    RequestContextHandlerBuilder, TEXTURE,
};

use std::time::Instant;
fn flag(name: &str) -> bool {
    std::env::args().any(|arg| arg == name)
}
struct State {
    mirror: Option<(Arc<Window>, wgpu::Surface<'static>)>,
    uniform: wgpu::Buffer,
    silk: Option<wgpu::BindGroup>,
    window: Arc<Window>,
    device: wgpu::Device,
    pipeline: wgpu::RenderPipeline,
    queue: wgpu::Queue,
    size: winit::dpi::PhysicalSize<u32>,
    surface: wgpu::Surface<'static>,
    surface_format: wgpu::TextureFormat,
    quad: Geometry,
}

impl State {
    async fn new(window: Arc<Window>, other: Option<Arc<Window>>) -> State {
        let instance = wgpu::Instance::new(wgpu::InstanceDescriptor {
            #[cfg(target_os = "windows")]
            backends: if flag("--vulkan") && !flag("--browser") {
                Backends::VULKAN
            } else {
                Backends::DX12
            },
            #[cfg(target_os = "macos")]
            backends: Backends::from_comma_list("metal"),
            #[cfg(target_os = "linux")]
            backends: Backends::from_comma_list("vulkan"),
            //flags: wgpu::InstanceFlags::debugging(),
            ..wgpu::InstanceDescriptor::new_without_display_handle()
        });
        let adapter = instance
            .request_adapter(&wgpu::RequestAdapterOptions {
                ..Default::default()
            })
            .await
            .unwrap();
        println!(
            "adapter={:?} backend={:?}",
            adapter.get_info().name,
            adapter.get_info().backend
        );
        let (device, queue) = adapter
            .request_device(&wgpu::DeviceDescriptor {
                #[cfg(all(target_os = "linux", feature = "accelerated_osr"))]
                required_features: wgpu::Features::VULKAN_EXTERNAL_MEMORY_DMA_BUF,
                required_limits: wgpu::Limits {
                    max_non_sampler_bindings: 2048,
                    ..Default::default()
                },
                ..Default::default()
            })
            .await
            .unwrap();

        let size = window.inner_size();

        let surface = instance.create_surface(window.clone()).unwrap();
        let surface_format = wgpu::TextureFormat::Bgra8Unorm;
        let texture_bind_group_layout =
            device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
                label: Some("Cef Texture Bind Group Layout"),
                entries: &[
                    wgpu::BindGroupLayoutEntry {
                        binding: 0,
                        visibility: wgpu::ShaderStages::FRAGMENT,
                        ty: wgpu::BindingType::Texture {
                            multisampled: false,
                            view_dimension: wgpu::TextureViewDimension::D2,
                            sample_type: wgpu::TextureSampleType::Float { filterable: true },
                        },
                        count: None,
                    },
                    wgpu::BindGroupLayoutEntry {
                        binding: 1,
                        visibility: wgpu::ShaderStages::FRAGMENT,
                        ty: wgpu::BindingType::Sampler(wgpu::SamplerBindingType::Filtering),
                        count: None,
                    },
                ],
            });
        let browser = flag("--browser");
        let uniform = device.create_buffer(&wgpu::BufferDescriptor {
            label: None,
            size: 16,
            usage: wgpu::BufferUsages::UNIFORM | wgpu::BufferUsages::COPY_DST,
            mapped_at_creation: false,
        });
        let shader = device.create_shader_module(wgpu::ShaderModuleDescriptor {
            label: Some("Cef Shader"),
            source: wgpu::ShaderSource::Wgsl(
                (if browser {
                    include_str!("shader.wgsl")
                } else {
                    include_str!("silk.wgsl")
                })
                .into(),
            ),
        });

        let render_pipeline_layout =
            device.create_pipeline_layout(&wgpu::PipelineLayoutDescriptor {
                label: Some("Cef Pipeline Layout"),
                bind_group_layouts: &[Some(&texture_bind_group_layout)],
                immediate_size: 0,
            });
        let pipeline = device.create_render_pipeline(&wgpu::RenderPipelineDescriptor {
            label: Some("Cef Render Pipeline"),
            layout: browser.then_some(&render_pipeline_layout),
            vertex: wgpu::VertexState {
                module: &shader,
                entry_point: Some("vs_main"),
                buffers: &[Some(Vertex::desc())],
                compilation_options: Default::default(),
            },
            fragment: Some(wgpu::FragmentState {
                module: &shader,
                entry_point: Some("fs_main"),
                targets: &[Some(wgpu::ColorTargetState {
                    format: wgpu::TextureFormat::Bgra8Unorm,
                    blend: Some(wgpu::BlendState {
                        color: wgpu::BlendComponent::OVER,
                        alpha: wgpu::BlendComponent::OVER,
                    }),
                    write_mask: wgpu::ColorWrites::ALL,
                })],
                compilation_options: Default::default(),
            }),
            primitive: wgpu::PrimitiveState {
                topology: wgpu::PrimitiveTopology::TriangleStrip,
                strip_index_format: None,
                front_face: wgpu::FrontFace::Cw,
                cull_mode: Some(wgpu::Face::Back),
                polygon_mode: wgpu::PolygonMode::Fill,
                unclipped_depth: false,
                conservative: false,
            },
            depth_stencil: None,
            multisample: wgpu::MultisampleState {
                count: 1,
                mask: !0,
                alpha_to_coverage_enabled: false,
            },
            multiview_mask: None,
            cache: None,
        });
        let quad = Geometry::new(&device);

        let silk = (!browser).then(|| {
            device.create_bind_group(&wgpu::BindGroupDescriptor {
                label: None,
                layout: &pipeline.get_bind_group_layout(0),
                entries: &[wgpu::BindGroupEntry {
                    binding: 0,
                    resource: uniform.as_entire_binding(),
                }],
            })
        });
        let mirror = other.map(|w| (w.clone(), instance.create_surface(w).unwrap()));
        let state = State {
            silk,
            uniform,
            mirror,
            window,
            pipeline,
            device,
            queue,
            size,
            surface,
            surface_format,
            quad,
        };

        state.configure_surface();

        state
    }

    fn get_window(&self) -> &Window {
        &self.window
    }

    fn configure_surface(&self) {
        let surface_config = wgpu::SurfaceConfiguration {
            usage: wgpu::TextureUsages::RENDER_ATTACHMENT,
            format: self.surface_format,
            color_space: wgpu::SurfaceColorSpace::Auto,
            view_formats: vec![self.surface_format],
            alpha_mode: wgpu::CompositeAlphaMode::Auto,
            width: self.size.width,
            height: self.size.height,
            desired_maximum_frame_latency: 2,
            present_mode: wgpu::PresentMode::AutoVsync,
        };
        self.surface.configure(&self.device, &surface_config);
        if let Some((_, surface)) = &self.mirror {
            surface.configure(&self.device, &surface_config);
        }
    }

    fn resize(&mut self, new_size: winit::dpi::PhysicalSize<u32>) {
        if new_size.width > 0 && new_size.height > 0 {
            self.size = new_size;
            self.configure_surface();
        }
    }

    fn render(&self, seconds: f32) -> bool {
        if self.silk.is_some() {
            self.queue.write_buffer(
                &self.uniform,
                0,
                bytemuck::cast_slice(&[
                    self.size.width as f32,
                    self.size.height as f32,
                    seconds,
                    0.,
                ]),
            );
        }
        if !self.draw(&self.window, &self.surface) {
            return false;
        }
        if let Some((w, s)) = &self.mirror {
            return self.draw(w, s);
        }
        true
    }
    fn draw(&self, window: &Window, surface: &wgpu::Surface) -> bool {
        let surface_texture = match surface.get_current_texture() {
            CurrentSurfaceTexture::Success(success) => success,
            CurrentSurfaceTexture::Suboptimal(frame) => frame,
            CurrentSurfaceTexture::Lost | CurrentSurfaceTexture::Outdated => {
                self.configure_surface();
                return false;
            }
            _ => return false,
        };

        let frame = surface_texture
            .texture
            .create_view(&wgpu::TextureViewDescriptor {
                label: Some("Surface"),
                format: Some(wgpu::TextureFormat::Bgra8Unorm),
                ..Default::default()
            });

        let mut encoder = self
            .device
            .create_command_encoder(&wgpu::CommandEncoderDescriptor {
                label: Some("Render Encoder"),
            });
        TEXTURE.with_borrow_mut(|textures| {
            let Some(bind_group) = self.silk.as_ref().or(textures.as_ref()) else {
                return;
            };
            {
                let mut render_pass = encoder.begin_render_pass(&wgpu::RenderPassDescriptor {
                    label: Some("Cef Render Pass"),
                    color_attachments: &[Some(wgpu::RenderPassColorAttachment {
                        view: &frame,
                        resolve_target: None,
                        ops: wgpu::Operations {
                            load: wgpu::LoadOp::Clear(wgpu::Color::BLACK),
                            store: wgpu::StoreOp::Store,
                        },
                        depth_slice: None,
                    })],
                    ..Default::default()
                });
                render_pass.set_pipeline(&self.pipeline);
                render_pass.set_bind_group(0, bind_group, &[]);
                render_pass.set_vertex_buffer(0, self.quad.vertex_buffer.slice(..));
                render_pass.draw(0..self.quad.vertex_count, 0..1);
            }
            self.queue.submit(std::iter::once(encoder.finish()));
        });

        window.pre_present_notify();
        self.queue.present(surface_texture);
        true
    }
}

struct App {
    cursor: MouseEvent,
    start: Instant,
    frames: Vec<f64>,
    last_paint: u64,
    next: Instant,
    state: Option<State>,
    browser: Option<Browser>,
}

struct Browser {
    browser: cef::Browser,
    size: std::rc::Rc<RefCell<winit::dpi::LogicalSize<f32>>>,
}

impl App {
    fn new() -> Self {
        App {
            cursor: Default::default(),
            start: Instant::now(),
            frames: vec![],
            last_paint: 0,
            next: Instant::now(),
            state: None,
            browser: None,
        }
    }
}

impl ApplicationHandler for App {
    fn resumed(&mut self, event_loop: &ActiveEventLoop) {
        if self.state.is_some() {
            return;
        }
        let mut monitors: Vec<_> = event_loop.available_monitors().collect();
        monitors.sort_by_key(|m| m.position().x.abs());
        let make = |idx: usize| {
            let m = &monitors[idx % monitors.len()];
            let size = winit::dpi::PhysicalSize::new(1280u32, 720u32);
            let pos = m.position();
            println!("display={:?} origin={:?}", m.name(), pos);
            let center = winit::dpi::PhysicalPosition::new(
                pos.x + (m.size().width as i32 - 1280) / 2,
                pos.y + (m.size().height as i32 - 720) / 2,
            );
            Arc::new(
                event_loop
                    .create_window(
                        WindowAttributes::default()
                            .with_title(if flag("--browser") {
                                "Drift • CEF + wgpu"
                            } else {
                                "Drift • Native Silk"
                            })
                            .with_inner_size(size)
                            .with_position(center)
                            .with_resizable(false),
                    )
                    .unwrap(),
            )
        };
        let window = make(0);
        let other = flag("--mirror").then(|| make(1));
        self.state = Some(pollster::block_on(State::new(window.clone(), other)));
        if !flag("--browser") {
            return;
        }
        let accelerated_osr = cfg!(all(
            any(
                target_os = "macos",
                target_os = "windows",
                target_os = "linux"
            ),
            feature = "accelerated_osr"
        ));
        let window_info = WindowInfo {
            windowless_rendering_enabled: true as _,
            shared_texture_enabled: accelerated_osr as _,
            external_begin_frame_enabled: 0,
            ..Default::default()
        };

        let device_scale_factor = window.scale_factor();
        let (render_handler, browser_size) = OsrRenderHandler::new(
            self.state.as_ref().unwrap().device.clone(),
            self.state.as_ref().unwrap().queue.clone(),
            device_scale_factor as _,
            window.inner_size().to_logical(device_scale_factor),
        );

        let browser_settings = BrowserSettings {
            windowless_frame_rate: 60,
            ..Default::default()
        };
        let mut context = cef::request_context_create_context(
            Some(&RequestContextSettings::default()),
            Some(&mut RequestContextHandlerBuilder::build(
                OsrRequestContextHandler {},
            )),
        );

        let browser = cef::browser_host_create_browser_sync(
            Some(&window_info),
            Some(&mut ClientBuilder::build(render_handler)),
            Some(&CefString::from(
                format!(
                    "file:///{}",
                    std::env::current_dir()
                        .unwrap()
                        .join("silk.html")
                        .display()
                        .to_string()
                        .replace('\\', "/")
                )
                .as_str(),
            )),
            Some(&browser_settings),
            None,
            context.as_mut(),
        );
        assert!(browser.is_some());

        self.browser.replace(Browser {
            browser: browser.unwrap(),
            size: browser_size,
        });

        window.request_redraw();
    }

    fn window_event(&mut self, event_loop: &ActiveEventLoop, _id: WindowId, event: WindowEvent) {
        let state = self.state.as_mut().unwrap();
        match event {
            WindowEvent::CloseRequested => {
                event_loop.exit();
            }
            WindowEvent::KeyboardInput { event, .. } if event.state.is_pressed() => {
                if event.logical_key == winit::keyboard::NamedKey::Escape {
                    event_loop.exit();
                } else if let Some(host) = self.browser.as_ref().and_then(|b| b.browser.host()) {
                    for ch in event.text.unwrap_or_default().encode_utf16() {
                        host.send_key_event(Some(&KeyEvent {
                            type_: KeyEventType::CHAR,
                            character: ch,
                            windows_key_code: ch as i32,
                            ..Default::default()
                        }));
                    }
                }
            }
            WindowEvent::CursorMoved { position, .. } => {
                let p = position.to_logical::<i32>(state.window.scale_factor());
                self.cursor.x = p.x;
                self.cursor.y = p.y;
                if let Some(host) = self.browser.as_ref().and_then(|b| b.browser.host()) {
                    host.send_mouse_move_event(Some(&self.cursor), 0);
                }
            }
            WindowEvent::MouseInput {
                state: button,
                button: winit::event::MouseButton::Left,
                ..
            } => {
                if let Some(host) = self.browser.as_ref().and_then(|b| b.browser.host()) {
                    host.set_focus(1);
                    host.send_mouse_click_event(
                        Some(&self.cursor),
                        MouseButtonType::LEFT,
                        (!button.is_pressed()) as i32,
                        1,
                    );
                }
            }
            WindowEvent::Resized(size) if state.window.id() == _id => {
                state.resize(size);
                if let Some(browser) = self.browser.as_mut() {
                    *browser.size.borrow_mut() =
                        size.to_logical(self.state.as_ref().unwrap().get_window().scale_factor());
                    if let Some(host) = self.browser.as_mut().and_then(|b| b.browser.host()) {
                        host.was_resized();
                    }
                }
            }
            _ => (),
        }
    }
}

fn main() -> std::process::ExitCode {
    #[cfg(target_os = "macos")]
    let _loader = {
        let loader = library_loader::LibraryLoader::new(&std::env::current_exe().unwrap(), false);
        assert!(loader.load());
        loader
    };

    env_logger::init();

    let mut bench = App::new();
    if !flag("--browser") && !std::env::args().any(|s| s.starts_with("--type=")) {
        return run(&mut bench);
    }
    let _ = api_hash(sys::CEF_API_VERSION_LAST, 0);

    let args = Args::new();
    let cmd = args.as_cmd_line().unwrap();

    let switch = CefString::from("type");
    let is_browser_process = cmd.has_switch(Some(&switch)) != 1;
    let mut app = webrender::AppBuilder::build(OsrApp::new());
    let ret = execute_process(
        Some(args.as_main_args()),
        Some(&mut app),
        std::ptr::null_mut(),
    );

    if is_browser_process {
        assert!(ret == -1, "cannot execute browser process");
    } else {
        let process_type = CefString::from(&cmd.switch_value(Some(&switch)));
        println!("launch process {process_type}");
        assert!(ret >= 0, "cannot execute non-browser process");
        // non-browser process does not initialize cef
        return 0.into();
    }
    let settings = Settings {
        root_cache_path: CefString::from(
            std::env::current_dir()
                .unwrap()
                .join("profile")
                .to_str()
                .unwrap(),
        ),
        windowless_rendering_enabled: true as _,
        external_message_pump: true as _,
        ..Default::default()
    };
    assert_eq!(
        initialize(
            Some(args.as_main_args()),
            Some(&settings),
            Some(&mut app),
            std::ptr::null_mut(),
        ),
        1
    );

    let ret = run(&mut bench);
    if let Some(browser) = bench.browser.take() {
        if let Some(host) = browser.browser.host() {
            host.close_browser(1);
        }
        drop(browser);
        for _ in 0..100 {
            do_message_loop_work();
            sleep(Duration::from_millis(2));
        }
    }
    TEXTURE.with_borrow_mut(|t| {
        t.take();
    });
    drop(bench);
    cef::shutdown();
    ret
}
fn run(app: &mut App) -> ExitCode {
    let mut event_loop = EventLoop::new().unwrap();
    event_loop.set_control_flow(ControlFlow::Poll);
    let timed = flag("--bench");
    let browser = flag("--browser");
    let tick = Duration::from_secs_f64(1. / 60.);
    loop {
        if browser {
            do_message_loop_work();
        }
        if let PumpStatus::Exit(code) = event_loop.pump_app_events(Some(Duration::ZERO), app) {
            return ExitCode::from(code as u8);
        }
        let now = Instant::now();
        let t = app.start.elapsed().as_secs_f64();
        let paints = webrender::PAINTS.with(|n| n.get());
        if timed && t >= 13. {
            let mut intervals: Vec<_> = app
                .frames
                .windows(2)
                .map(|w| (w[1] - w[0]) * 1000.)
                .collect();
            intervals.sort_by(f64::total_cmp);
            println!(
                "frames={} fps={:.1} p95_ms={:.2} paints={}",
                app.frames.len(),
                app.frames.len() as f64 / 10.,
                intervals.get(intervals.len() * 95 / 100).unwrap_or(&0.),
                paints
            );
            return if app.frames.len() > 1 {
                ExitCode::SUCCESS
            } else {
                ExitCode::FAILURE
            };
        }
        if (browser && paints != app.last_paint) || (!browser && now >= app.next) {
            if let Some(s) = &app.state {
                if s.render(t as f32) {
                    if app.frames.is_empty()
                        && app.last_paint == 0
                        && app.next <= app.start + Duration::from_millis(1)
                    {
                        println!("first_submit_ms={:.1} size={:?}", t * 1000., s.size);
                    }
                    if timed && t >= 3. {
                        app.frames.push(t);
                    }
                    app.last_paint = paints;
                    if app.next + tick < now {
                        app.next = now;
                    }
                    app.next += tick;
                }
            }
        }
        if browser {
            sleep(Duration::from_millis(1));
        } else {
            sleep(app.next.saturating_duration_since(Instant::now()));
        }
    }
}

#[repr(C)]
#[derive(Copy, Clone, Debug, bytemuck::Pod, bytemuck::Zeroable)]
struct Vertex {
    position: [f32; 3],
    tex_coords: [f32; 2],
}

impl Vertex {
    const ATTRIBS: [wgpu::VertexAttribute; 2] =
        wgpu::vertex_attr_array![0 => Float32x3, 1 => Float32x2];

    fn desc<'a>() -> wgpu::VertexBufferLayout<'a> {
        wgpu::VertexBufferLayout {
            array_stride: std::mem::size_of::<Self>() as wgpu::BufferAddress,
            step_mode: wgpu::VertexStepMode::Vertex,
            attributes: &Self::ATTRIBS,
        }
    }
}

struct Geometry {
    vertex_buffer: wgpu::Buffer,
    vertex_count: u32,
}

impl Geometry {
    fn new(device: &wgpu::Device) -> Self {
        let x = -1.0;
        let y = 1.0;
        let width = 2.0;
        let height = 2.0;
        let z = 1.0; // Z value for 2D quad

        let vertices = [
            Vertex {
                position: [x, y, z],
                tex_coords: [0.0, 0.0],
            },
            Vertex {
                position: [x + width, y, z],
                tex_coords: [1.0, 0.0],
            },
            Vertex {
                position: [x, y - height, z],
                tex_coords: [0.0, 1.0],
            },
            Vertex {
                position: [x + width, y - height, z],
                tex_coords: [1.0, 1.0],
            },
        ];

        let vertex_buffer = device.create_buffer_init(&wgpu::util::BufferInitDescriptor {
            label: Some("Quad Vertex Buffer"),
            contents: bytemuck::cast_slice(&vertices),
            usage: wgpu::BufferUsages::VERTEX,
        });

        Self {
            vertex_buffer,
            vertex_count: vertices.len() as u32,
        }
    }
}
