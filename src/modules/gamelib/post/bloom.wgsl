// Bloom bright pass + gaussian blur: WGSL port of BLOOM_BRIGHT_FS
// and BLOOM_BLUR_FS, selected by uniforms.uMode (0 = bright, 1 = gauss).
// Branching on a uniform is uniform control flow, so sampling stays legal;
// textureSampleLevel is used throughout regardless.

struct Uniforms {
    uLowRes: vec2f,
    uDir: vec2f,
    uMode: f32,
    uThreshold: f32,
}

@group(0) @binding(0) var<uniform> uniforms: Uniforms;
@group(0) @binding(1) var tScene: texture_2d<f32>;
@group(0) @binding(2) var bloomSampler: sampler;

struct Vertex {
    @location(0) position: vec3f,
    @location(1) uv: vec2f,
}

struct VertexOutput {
    @builtin(position) position: vec4f,
    @location(0) uv: vec2f,
}

@vertex
fn vs(in: Vertex) -> VertexOutput {
    var out: VertexOutput;
    out.position = vec4f(in.position, 1.0);
    out.uv = in.uv;
    return out;
}

fn flipY(uv: vec2f) -> vec2f {
    return vec2f(uv.x, 1.0 - uv.y);
}

fn samp(glUv: vec2f) -> vec3f {
    return textureSampleLevel(tScene, bloomSampler, flipY(glUv), 0.0).rgb;
}

@fragment
fn fs(in: VertexOutput) -> @location(0) vec4f {
    let glUv = in.uv;
    if (uniforms.uMode < 0.5) {
        // Bright pass: soft-knee threshold fused with a horizontal gaussian.
        var acc = vec3f(0.0);
        for (var i = -6; i <= 6; i++) {
            let w = exp(-f32(i * i) / 18.0);
            for (var j = -1; j <= 1; j += 2) {
                let off = vec2f(f32(i) * 2.0, f32(j)) / uniforms.uLowRes;
                let s = min(samp(glUv + off), vec3f(6.0));
                let l = max(s.r, max(s.g, s.b));
                acc += s * (max(l - uniforms.uThreshold, 0.0) / max(l, 0.0001)) * w;
            }
        }
        return vec4f(acc / 14.6, 1.0);
    }
    // Gaussian blur (5-tap, bilinear-friendly offsets).
    var c = samp(glUv) * 0.227027;
    c += (samp(glUv + uniforms.uDir * 1.384615) + samp(glUv - uniforms.uDir * 1.384615)) * 0.316216;
    c += (samp(glUv + uniforms.uDir * 3.230769) + samp(glUv - uniforms.uDir * 3.230769)) * 0.070270;
    return vec4f(c, 1.0);
}
