// validate-prepend: ../../../core/engine.wgsl
// Instanced camera-facing quads (Stage 6): hero halo, flame glows, dust,
// mist, health bars, embers. Instance data (12 floats):
//   iPos  = world xyz, sizeX
//   iData = sizeY, color.rgb
//   iMisc = alpha, fraction, anchorLeft, _pad
// anchorLeft=1 scales the quad's local X from the left edge by `fraction`
// (health-bar foreground). `camera` comes from the engine block.

@group(0) @binding(0) var tMap: texture_2d<f32>;
@group(0) @binding(1) var texSampler: sampler;

struct Vertex {
    @location(0) position: vec3f,
    @location(2) uv: vec2f,
    @location(3) iPos: vec4f,
    @location(4) iData: vec4f,
    @location(5) iMisc: vec4f,
}

struct VertexOutput {
    @builtin(position) position: vec4f,
    @location(0) uv: vec2f,
    @location(1) color: vec4f,
    @location(2) useTex: f32,
}

fn quatRotate(q: vec4f, v: vec3f) -> vec3f {
    return v + 2.0 * cross(q.xyz, cross(q.xyz, v) + q.w * v);
}

@vertex
fn vs(in: Vertex) -> VertexOutput {
    var out: VertexOutput;
    let right = quatRotate(camera.cameraQuaternion, vec3f(1.0, 0.0, 0.0));
    let up = quatRotate(camera.cameraQuaternion, vec3f(0.0, 1.0, 0.0));
    var lx = in.position.x * 0.5;
    if (in.iMisc.z > 0.5) {
        lx = mix(-0.5, -0.5 + in.iMisc.y, in.position.x * 0.5 + 0.5);
    }
    let world = in.iPos.xyz + right * lx * in.iPos.w + up * in.position.y * 0.5 * in.iData.x;
    out.position = camera.projectionMatrix * (camera.viewMatrix * vec4f(world, 1.0));
    out.uv = in.uv;
    out.color = vec4f(in.iData.yzw, in.iMisc.x);
    out.useTex = in.iMisc.w;
    return out;
}

@fragment
fn fs(in: VertexOutput) -> @location(0) vec4f {
    // Sample unconditionally (textureSample needs uniform control flow), then select.
    let tex = textureSample(tMap, texSampler, in.uv);
    let t = select(vec4f(1.0), tex, in.useTex > 0.5);
    return vec4f(in.color.rgb * t.rgb, in.color.a * t.a);
}
