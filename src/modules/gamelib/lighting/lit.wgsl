// validate-prepend: ../../../core/engine.wgsl
// Uber lit shader (Stage 2): shared by every material. Two variants are built
// from this one source in gfx/context.ts: instanced (this file as-is) and
// plain, by stripping the __INST_*__ marker blocks and swapping in
// object.modelMatrix. `camera`/`object`/`time` come from the engine block.

struct Uniforms {
    color: vec3f,
    roughness: f32,
    metalness: f32,
    opacity: f32,
    emissive: vec3f,
    emissiveIntensity: f32,
    unlit: f32,
    uvScale: f32,
}

// Flat light fields (1 hero + 6 warm + 2 cold, pos.xyz+range / color.rgb+intensity)
// instead of arrays: no StructView array-format surprises.
struct Lights {
    hemiSky: vec3f,
    hemiIntensity: f32,
    hemiGround: vec3f,
    fogDensity: f32,
    fogColor: vec3f,
    _pad0: f32,
    heroPos: vec4f,
    heroColor: vec4f,
    warm0Pos: vec4f,
    warm0Color: vec4f,
    warm1Pos: vec4f,
    warm1Color: vec4f,
    warm2Pos: vec4f,
    warm2Color: vec4f,
    warm3Pos: vec4f,
    warm3Color: vec4f,
    warm4Pos: vec4f,
    warm4Color: vec4f,
    warm5Pos: vec4f,
    warm5Color: vec4f,
    cold0Pos: vec4f,
    cold0Color: vec4f,
    cold1Pos: vec4f,
    cold1Color: vec4f,
    // Heightfield shadow map (Stage 7 option c): size across, camera top Y, ortho near, far.
    shadowParams: vec4f,
}

@group(0) @binding(0) var<uniform> uniforms: Uniforms;
@group(0) @binding(1) var<uniform> lights: Lights;
@group(0) @binding(2) var tMap: texture_2d<f32>;
@group(0) @binding(3) var texSampler: sampler;
@group(0) @binding(4) var tShadowMap: texture_2d<f32>;
@group(0) @binding(5) var shadowSampler: sampler;

struct Vertex {
    @location(0) position: vec3f,
    @location(1) normal: vec3f,
    @location(2) uv: vec2f,
    //__INST_ATTRS_BEGIN__
    @location(3) iCol0: vec4f,
    @location(4) iCol1: vec4f,
    @location(5) iCol2: vec4f,
    @location(6) iCol3: vec4f,
    @location(7) iTint: vec4f,
    //__INST_ATTRS_END__
}

struct VertexOutput {
    @builtin(position) position: vec4f,
    @location(0) normal: vec3f,
    @location(1) uv: vec2f,
    @location(2) worldPos: vec3f,
    @location(3) tint: vec4f,
    @location(4) viewDepth: f32,
}

@vertex
fn vs(in: Vertex) -> VertexOutput {
    var out: VertexOutput;
    //__INST_BODY_BEGIN__
    let model = mat4x4f(in.iCol0, in.iCol1, in.iCol2, in.iCol3);
    let tint = in.iTint;
    // Inverse-transpose of rotation*scale: each column divided by its squared length,
    // so non-uniformly scaled (and rotated) props shade like Three's normalMatrix.
    let c0 = in.iCol0.xyz;
    let c1 = in.iCol1.xyz;
    let c2 = in.iCol2.xyz;
    out.normal = mat3x3f(c0 / max(dot(c0, c0), 1e-8), c1 / max(dot(c1, c1), 1e-8), c2 / max(dot(c2, c2), 1e-8)) * in.normal;
    //__INST_BODY_END__
    let world = model * vec4f(in.position, 1.0);
    let viewPos = camera.viewMatrix * world;
    out.position = camera.projectionMatrix * viewPos;
    out.worldPos = world.xyz;
    out.uv = in.uv * uniforms.uvScale;
    out.tint = tint;
    out.viewDepth = -viewPos.z;
    return out;
}

const PI: f32 = 3.14159265;

// Three punctual falloff (decay 1): smooth cutoff^2 / max(d, eps), per master plan decision 4.
fn shadeLight(worldPos: vec3f, posRange: vec4f, colInt: vec4f, albedo: vec3f, n: vec3f, viewDir: vec3f, roughness: f32, metalness: f32) -> vec3f {
    if (colInt.a <= 0.0) { return vec3f(0.0); }
    let toL = posRange.xyz - worldPos;
    let d = length(toL);
    if (d >= posRange.w) { return vec3f(0.0); }
    let l = toL / max(d, 0.001);
    let ndl = max(dot(n, l), 0.0);
    if (ndl <= 0.0) { return vec3f(0.0); }
    let atten = pow(saturate(1.0 - pow(d / posRange.w, 4.0)), 2.0) / max(d, 0.01);
    let radiance = colInt.rgb * colInt.a * atten;
    // Three (r155+ physical lights): irradiance * BRDF_Lambert, BRDF_Lambert = albedo / PI,
    // and metals have no diffuse. The game's intensities were tuned against that.
    let diffuse = albedo * (1.0 - metalness) * radiance * ndl / PI;
    // Cheap GGX specular (no full MeshStandardMaterial parity needed, plan item 3).
    let h = normalize(l + viewDir);
    let ndh = max(dot(n, h), 0.0);
    let ndv = max(dot(n, viewDir), 0.001);
    let alpha = max(roughness, 0.0525) * max(roughness, 0.0525);
    let alpha2 = alpha * alpha;
    let denom = ndh * ndh * (alpha2 - 1.0) + 1.0;
    let distD = alpha2 / max(PI * denom * denom, 0.001);
    let k = alpha / 2.0;
    let g = (ndl / (ndl * (1.0 - k) + k)) * (ndv / (ndv * (1.0 - k) + k));
    let f0 = mix(vec3f(0.04), albedo, metalness);
    let f = f0 + (vec3f(1.0) - f0) * pow(1.0 - max(dot(h, viewDir), 0.0), 5.0);
    let spec = distD * g * f / max(4.0 * ndv * ndl, 0.001) * radiance * ndl;
    return diffuse + spec;
}

// Top-down heightfield (Stage 7): caster top height at a world XZ column.
fn shadowHeightAt(xz: vec2f) -> f32 {
    let uv = (xz - lights.heroPos.xz) / lights.shadowParams.x + 0.5;
    if (uv.x < 0.001 || uv.x > 0.999 || uv.y < 0.001 || uv.y > 0.999) { return -1000.0; }
    let d = textureSampleLevel(tShadowMap, shadowSampler, uv, 0.0).r;
    return lights.shadowParams.y - d * lights.shadowParams.w;
}

// One ray fragment->(hero light + lateral offset) through the heightfield; 1 = lit, 0 = occluded.
fn heroShadowRay(pos: vec3f, lightOffset: vec2f) -> f32 {
    let toL = vec3f(lights.heroPos.x + lightOffset.x - pos.x, lights.heroPos.y - pos.y, lights.heroPos.z + lightOffset.y - pos.z);
    let distXZ = length(toL.xz);
    if (distXZ < 0.001) { return 1.0; }
    let dir = toL.xz / distXZ;
    // Fixed ~0.2-unit steps (up to 28) so thin casters like barrels (0.6 wide) are not stepped over.
    let steps = min(28.0, ceil(distXZ / 0.2));
    for (var i = 1; i <= 28; i++) {
        let f = min(f32(i) / steps, 1.0);
        let xz = pos.xz + dir * (distXZ * f);
        let rayY = mix(pos.y, lights.heroPos.y, f);
        if (shadowHeightAt(xz) > rayY + 0.06) { return 0.0; }
        if (f >= 1.0) { break; }
    }
    return 1.0;
}

// Three uses a soft (PCF) point-light shadow; three rays to a light spread ±0.22 laterally give a comparable penumbra.
fn heroShadowFactor(worldPos: vec3f, n: vec3f) -> f32 {
    let pos = worldPos + n * 0.05;
    let d = lights.heroPos.xz - pos.xz;
    let l = length(d);
    if (l < 0.001) { return 1.0; }
    let perp = vec2f(-d.y, d.x) / l * 0.22;
    return (heroShadowRay(pos, vec2f(0.0)) + heroShadowRay(pos, perp) + heroShadowRay(pos, -perp)) / 3.0;
}

@fragment
fn fs(in: VertexOutput) -> @location(0) vec4f {
    let tex = textureSample(tMap, texSampler, in.uv);
    let albedo = uniforms.color * tex.rgb * in.tint.rgb;
    let alpha = uniforms.opacity * in.tint.a * tex.a;
    if (uniforms.unlit > 0.5) {
        return vec4f(albedo, alpha);
    }
    let n = normalize(in.normal);
    let viewDir = normalize(camera.cameraPosition - in.worldPos);
    let roughness = uniforms.roughness;
    let metalness = uniforms.metalness;

    // Three: hemisphere irradiance also goes through BRDF_Lambert (/PI).
    var col = albedo * (1.0 - metalness) * mix(lights.hemiGround, lights.hemiSky, n.y * 0.5 + 0.5) * lights.hemiIntensity / PI;
    col += shadeLight(in.worldPos, lights.heroPos, lights.heroColor, albedo, n, viewDir, roughness, metalness) * heroShadowFactor(in.worldPos, n);
    col += shadeLight(in.worldPos, lights.warm0Pos, lights.warm0Color, albedo, n, viewDir, roughness, metalness);
    col += shadeLight(in.worldPos, lights.warm1Pos, lights.warm1Color, albedo, n, viewDir, roughness, metalness);
    col += shadeLight(in.worldPos, lights.warm2Pos, lights.warm2Color, albedo, n, viewDir, roughness, metalness);
    col += shadeLight(in.worldPos, lights.warm3Pos, lights.warm3Color, albedo, n, viewDir, roughness, metalness);
    col += shadeLight(in.worldPos, lights.warm4Pos, lights.warm4Color, albedo, n, viewDir, roughness, metalness);
    col += shadeLight(in.worldPos, lights.warm5Pos, lights.warm5Color, albedo, n, viewDir, roughness, metalness);
    col += shadeLight(in.worldPos, lights.cold0Pos, lights.cold0Color, albedo, n, viewDir, roughness, metalness);
    col += shadeLight(in.worldPos, lights.cold1Pos, lights.cold1Color, albedo, n, viewDir, roughness, metalness);
    col += uniforms.emissive * uniforms.emissiveIntensity;

    // FogExp2: 1 - exp(-density^2 * depth^2)
    let fogFactor = 1.0 - exp(-lights.fogDensity * lights.fogDensity * in.viewDepth * in.viewDepth);
    col = mix(col, lights.fogColor, clamp(fogFactor, 0.0, 1.0));
    return vec4f(col, alpha);
}
