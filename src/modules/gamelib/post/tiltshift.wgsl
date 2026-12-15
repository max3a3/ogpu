// Tilt-shift horizontal blur: WGSL port of BLUR_H_FS (Three renderer-shaders.js).
// GL-convention uv for maths (focusY), flipped only for sampling.
// textureSampleLevel everywhere: explicit LOD is allowed in non-uniform flow.

struct Uniforms {
    uLowRes: vec2f,
    uNearFar: vec2f,
    uFocusDepth: f32,
    uFocusY: f32,
    uTapsHalf: f32,
    _pad0: f32,
    uDepthRange: vec2f,
    uBand: vec2f,
}

@group(0) @binding(0) var<uniform> uniforms: Uniforms;
@group(0) @binding(1) var tScene: texture_2d<f32>;
@group(0) @binding(2) var tDepth: texture_depth_2d;
@group(0) @binding(3) var sceneSampler: sampler;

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

fn getCoC(glUv: vec2f) -> f32 {
    let tc = vec2i(clamp(flipY(glUv) * uniforms.uLowRes, vec2f(0.0), uniforms.uLowRes - 1.0));
    var raw = textureLoad(tDepth, tc, 0);
    if (raw > 0.99999) { raw = 1.0; }
    let dist = uniforms.uNearFar.x + raw * (uniforms.uNearFar.y - uniforms.uNearFar.x);
    let d = clamp((dist - uniforms.uDepthRange.x) / (uniforms.uDepthRange.y - uniforms.uDepthRange.x), 0.0, 1.0);
    let depthDiff = abs(d - uniforms.uFocusDepth);
    let yDist = abs(glUv.y - uniforms.uFocusY);
    let bandBlur = smoothstep(uniforms.uBand.x, uniforms.uBand.y, yDist);
    let depthBlur = smoothstep(0.032, 0.21, depthDiff);
    var coc = clamp(bandBlur * 0.72 + depthBlur * 0.36 + bandBlur * depthBlur * 0.34, 0.0, 1.0);
    let focusClear = 1.0 - smoothstep(0.085, 0.16, yDist);
    coc *= mix(1.0, smoothstep(0.055, 0.18, depthDiff), focusClear);
    return pow(clamp(coc, 0.0, 1.0), 1.10);
}

@fragment
fn fs(in: VertexOutput) -> @location(0) vec4f {
    let glUv = in.uv;
    let cCoC = getCoC(glUv);
    let base = textureSampleLevel(tScene, sceneSampler, flipY(glUv), 0.0).rgb;
    if (cCoC <= 0.008) {
        return vec4f(base, 1.0);
    }
    let stepX = (cCoC * 1.85) / uniforms.uLowRes.x;
    var acc = base * 1.15;
    var wSum = 1.15;
    for (var i = -6; i <= 6; i++) {
        if (i == 0 || abs(i) > i32(uniforms.uTapsHalf)) { continue; }
        let fi = f32(i);
        let gauss = exp(-(fi * fi) / 14.0);
        let sUv = clamp(glUv + vec2f(fi * stepX, 0.0), vec2f(0.002), vec2f(0.998));
        let sCoC = getCoC(sUv);
        var w = gauss * mix(0.25, 1.0, smoothstep(0.0, cCoC + 0.14, sCoC));
        let sCol = textureSampleLevel(tScene, sceneSampler, flipY(sUv), 0.0).rgb;
        let luma = dot(sCol, vec3f(0.299, 0.587, 0.114));
        w *= 1.0 + smoothstep(0.55, 1.45, luma) * cCoC * 0.55;
        acc += sCol * w;
        wSum += w;
    }
    return vec4f(acc / wSum, 1.0);
}
