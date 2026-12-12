// Song map: instanced quads in song time. See scene.ts for the instance layout and modes.
struct View {
  start_ms: f32,
  span_ms: f32,
  width_px: f32,   // canvas size in device pixels
  height_px: f32,
  dpr: f32,
  _pad0: f32,
  _pad1: f32,
  _pad2: f32,
};
@group(0) @binding(0) var<uniform> view: View;

struct Instance {
  @location(0) geom: vec4<f32>,   // rect: x0, x1, y0, y1   segment: xa, ya, xb, yb
  @location(1) style: vec4<f32>,  // width or min width (css px), mode, unused, unused
  @location(2) color: vec4<f32>,
};

struct Out {
  @builtin(position) position: vec4<f32>,
  @location(0) color: vec4<f32>,
  @location(1) y_units: f32,
  @location(2) uv: vec2<f32>,
  @location(3) @interpolate(flat) mode: f32,
  @location(4) @interpolate(flat) tops: vec2<f32>,
};

fn x_px(ms: f32) -> f32 { return (ms - view.start_ms) / view.span_ms * view.width_px; }
fn y_px(units: f32) -> f32 { return units / 100.0 * view.height_px; }
fn clip(p: vec2<f32>) -> vec4<f32> {
  return vec4<f32>(p.x / view.width_px * 2.0 - 1.0, 1.0 - p.y / view.height_px * 2.0, 0.0, 1.0);
}
// Two triangles per quad: corners (0,0) (1,0) (0,1) (0,1) (1,0) (1,1).
fn corner(i: u32) -> vec2<f32> {
  var corners = array<vec2<f32>, 6>(
    vec2<f32>(0.0, 0.0), vec2<f32>(1.0, 0.0), vec2<f32>(0.0, 1.0),
    vec2<f32>(0.0, 1.0), vec2<f32>(1.0, 0.0), vec2<f32>(1.0, 1.0));
  return corners[i];
}

@vertex
fn vs_rect(@builtin(vertex_index) vi: u32, inst: Instance) -> Out {
  let c = corner(vi);
  var x0 = x_px(inst.geom.x);
  var x1 = x_px(inst.geom.y);
  let min_w = inst.style.x * view.dpr;
  if (x1 - x0 < min_w) {
    let mid = (x0 + x1) * 0.5;
    x0 = mid - min_w * 0.5;
    x1 = mid + min_w * 0.5;
  }
  let y0 = y_px(inst.geom.z);
  let y1 = y_px(inst.geom.w);
  let p = vec2<f32>(mix(x0, x1, c.x), mix(y0, y1, c.y));
  var out: Out;
  out.position = clip(p);
  out.color = inst.color;
  out.y_units = mix(inst.geom.z, inst.geom.w, c.y);
  out.uv = c;
  out.mode = inst.style.y;
  out.tops = inst.style.zw;
  return out;
}

@vertex
fn vs_segment(@builtin(vertex_index) vi: u32, inst: Instance) -> Out {
  let c = corner(vi);
  let a = vec2<f32>(x_px(inst.geom.x), y_px(inst.geom.y));
  let b = vec2<f32>(x_px(inst.geom.z), y_px(inst.geom.w));
  let half_w = inst.style.x * view.dpr * 0.5;
  var dir = b - a;
  let len = length(dir);
  if (len < 0.0001) { dir = vec2<f32>(1.0, 0.0); } else { dir = dir / len; }
  let normal = vec2<f32>(-dir.y, dir.x);
  // Extend each end by half the width so neighbouring segments overlap at the joins.
  let along = mix(a - dir * half_w, b + dir * half_w, c.x);
  let p = along + normal * (c.y * 2.0 - 1.0) * half_w;
  var out: Out;
  out.position = clip(p);
  out.color = inst.color;
  out.y_units = p.y / view.height_px * 100.0;
  out.uv = c;
  out.mode = inst.style.y;
  out.tops = vec2<f32>(0.0, 0.0);
  return out;
}

// Energy palette by height: indigo at the floor, violet in the middle, pink at the peaks.
fn energy_rgb(y: f32) -> vec3<f32> {
  let t = clamp((90.0 - y) / 80.0, 0.0, 1.0);
  let indigo = vec3<f32>(0.388, 0.400, 0.945);
  let violet = vec3<f32>(0.655, 0.545, 0.980);
  let pink = vec3<f32>(0.941, 0.671, 0.988);
  if (t < 0.55) { return mix(indigo, violet, t / 0.55); }
  return mix(violet, pink, (t - 0.55) / 0.45);
}
fn energy_fill_alpha(y: f32) -> f32 {
  let t = clamp((90.0 - y) / 80.0, 0.0, 1.0);
  if (t < 0.55) { return mix(0.02, 0.2, t / 0.55); }
  return mix(0.2, 0.42, (t - 0.55) / 0.45);
}

@fragment
fn fs_main(in: Out) -> @location(0) vec4<f32> {
  var rgb = in.color.rgb;
  var alpha = in.color.a;
  let mode = i32(in.mode + 0.5);
  if (mode == 1) {
    rgb = energy_rgb(in.y_units);
  } else if (mode == 2) {
    // Fill only under the energy line, whose height runs from tops.x on the left to tops.y on the right.
    if (in.y_units < mix(in.tops.x, in.tops.y, in.uv.x)) { discard; }
    rgb = energy_rgb(in.y_units);
    alpha = alpha * energy_fill_alpha(in.y_units);
  } else if (mode == 3) {
    // Ramp: keep only the part under the diagonal from bottom-left to top-right.
    if (in.uv.y < 1.0 - in.uv.x) { discard; }
  }
  return vec4<f32>(rgb * alpha, alpha);
}
