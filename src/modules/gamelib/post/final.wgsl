// Final post pass (Stage 8): WGSL port of POST_FS — vertical tilt-shift
// blur, bloom add, filmic tonemap, gamma, grade, Bayer dither, vignette,
// hurt/flare/iris screen FX, grain. GL-convention uv for maths; sampling
// goes through flipY. textureSampleLevel everywhere (explicit LOD).

struct Uniforms {
    uLowRes: vec2f,
    uSub: vec2f,
    uNearFar: vec2f,
    uDepthRange: vec2f,
    uBand: vec2f,
    uShadowTint: vec3f,
    _p0: f32,
    uWarmTint: vec3f,
    _p1: f32,
    uLift: vec3f,
    _p2: f32,
    uEdgeColor: vec3f,
    _p3: f32,
    uEdgeTint: vec3f,
    _p4: f32,
    uDither: vec3f,
    uBloomIntensity: f32,
    uTime: f32,
    uFocusDepth: f32,
    uFocusY: f32,
    uTapsHalf: f32,
    uIris: f32,
    uFlash: f32,
    uEdgeAmount: f32,
    uVigFloor: f32,
    uGrain: f32,
    _pad: f32,
}

@group(0) @binding(0) var<uniform> uniforms: Uniforms;
@group(0) @binding(1) var tScene: texture_2d<f32>;
@group(0) @binding(2) var tBlurH: texture_2d<f32>;
@group(0) @binding(3) var tBloom: texture_2d<f32>;
@group(0) @binding(4) var tDepth: texture_depth_2d;
@group(0) @binding(5) var nearestSampler: sampler;
@group(0) @binding(6) var linearSampler: sampler;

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

fn sampScene(glUv: vec2f) -> vec3f {
    return textureSampleLevel(tScene, nearestSampler, flipY(glUv), 0.0).rgb;
}

fn sampBlur(glUv: vec2f) -> vec3f {
    return textureSampleLevel(tBlurH, linearSampler, flipY(glUv), 0.0).rgb;
}

fn bayer2(a: vec2f) -> f32 {
    let f = floor(a);
    let p = f - 2.0 * floor(f / 2.0);
    return fract(p.x * 0.5 + p.y * 0.75);
}

fn bayer8(p: vec2f) -> f32 {
    let f = floor(p);
    return bayer2(f) + bayer2(f * 0.5) * 0.25 + bayer2(f * 0.25) * 0.0625 + (0.5 / 64.0);
}

fn toneMapFilmic(x0: vec3f) -> vec3f {
    let x = x0 * 1.05;
    let a = x * (2.51 * x + 0.03);
    let b = x * (2.43 * x + 0.59) + 0.14;
    return clamp(a / b, vec3f(0.0), vec3f(1.0));
}

@fragment
fn fs(in: VertexOutput) -> @location(0) vec4f {
    let uv = in.uv + uniforms.uSub;
    let snapUv = (floor(uv * uniforms.uLowRes) + 0.5) / uniforms.uLowRes;
    let centerCoC = getCoC(snapUv);
    let sharpCol = sampScene(snapUv);
    var col = sharpCol;
    if (centerCoC > 0.01) {
        let stepY = (centerCoC * 1.85) / uniforms.uLowRes.y;
        var acc = sampBlur(uv) * 1.15;
        var wSum = 1.15;
        for (var i = -6; i <= 6; i++) {
            if (i == 0 || abs(i) > i32(uniforms.uTapsHalf)) { continue; }
            let fi = f32(i);
            let gauss = exp(-(fi * fi) / 14.0);
            let sUv = clamp(uv + vec2f(0.0, fi * stepY), vec2f(0.002), vec2f(0.998));
            let sCoC = getCoC(sUv);
            var w = gauss * mix(0.25, 1.0, smoothstep(0.0, centerCoC + 0.14, sCoC));
            let sCol = sampBlur(sUv);
            let lumaLin = dot(sCol, vec3f(0.299, 0.587, 0.114));
            w *= 1.0 + smoothstep(0.55, 1.45, lumaLin) * centerCoC * 0.55;
            acc += sCol * w;
            wSum += w;
        }
        let blurCol = acc / wSum;
        col = mix(sharpCol, blurCol, smoothstep(0.01, 0.16, centerCoC));
    }
    col += textureSampleLevel(tBloom, linearSampler, flipY(uv), 0.0).rgb * uniforms.uBloomIntensity;
    col += vec3f(1.0, 0.6, 0.28) * uniforms.uFlash * uniforms.uFlash * 0.2;
    col = toneMapFilmic(col);
    col = pow(max(col, vec3f(0.0)), vec3f(1.0 / 2.2));
    let luma = dot(col, vec3f(0.2126, 0.7152, 0.0722));
    let coolLift = uniforms.uLift * (1.0 - smoothstep(0.04, 0.34, luma));
    col += coolLift;
    col *= mix(uniforms.uShadowTint, uniforms.uWarmTint, smoothstep(0.18, 0.62, luma));
    let b = bayer8(uv * uniforms.uLowRes) - 0.5;
    let levels = uniforms.uDither.x;
    let gradMask = smoothstep(0.04, 0.18, luma) * (1.0 - smoothstep(0.72, 0.98, luma) * 0.55);
    let ditherStrength = uniforms.uDither.y * gradMask;
    let dithered = floor((col + b * (ditherStrength / levels)) * levels + 0.5) / levels;
    col = mix(col, dithered, uniforms.uDither.z);
    let vc = (in.uv - 0.5) * vec2f(1.14, 1.02);
    let vig = 1.0 - smoothstep(0.46, 1.08, dot(vc, vc) * 1.26);
    col *= mix(uniforms.uVigFloor, 1.0, vig);
    let edge = smoothstep(0.10, 0.62, dot(vc, vc));
    let hurt = uniforms.uEdgeAmount;
    col = mix(col, uniforms.uEdgeColor + col * uniforms.uEdgeTint, edge * hurt * 0.72);
    col = mix(col, vec3f(dot(col, vec3f(0.2126, 0.7152, 0.0722))), uniforms.uFlash * 0.5);
    let ic = (snapUv - vec2f(0.5, uniforms.uFocusY)) * vec2f(uniforms.uLowRes.x / uniforms.uLowRes.y, 1.0);
    let irisR = uniforms.uIris * (0.75 + 0.6 * uniforms.uLowRes.x / uniforms.uLowRes.y);
    col *= select(0.0, 1.0, uniforms.uIris >= 1.0 || length(ic) <= irisR);
    let grainSeed = dot(floor(in.uv * vec2f(1920.0, 1080.0)), vec2f(12.9898, 78.233)) + fract(uniforms.uTime * 17.31) * 43.7;
    let grain = fract(sin(grainSeed) * 43758.5453) - 0.5;
    col += grain * uniforms.uGrain;
    return vec4f(clamp(col, vec3f(0.0), vec3f(1.0)), 1.0);
}
