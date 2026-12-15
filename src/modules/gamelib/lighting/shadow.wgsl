// validate-prepend: ../../../core/engine.wgsl
// Heightfield caster shader. Writes the caster's normalized distance below
// the shadow camera's top plane into an rgba16float target (depth attachment
// still resolves occlusion). Plain variant is built by stripping the
// __INST_*__ markers (see variant.js). shadowTopY/shadowFar are pipeline
// overrides owned by the shadow handle, mirrored into the receiver's
// shadowParams uniform (span, top, near, far).

override shadowTopY: f32 = 30.0;
override shadowFar: f32 = 40.0;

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
    @location(0) worldY: f32,
}

@vertex
fn vs(in: Vertex) -> VertexOutput {
    var out: VertexOutput;
    //__INST_BODY_BEGIN__
    let model = mat4x4f(in.iCol0, in.iCol1, in.iCol2, in.iCol3);
    //__INST_BODY_END__
    let world = model * vec4f(in.position, 1.0);
    out.position = camera.projectionMatrix * (camera.viewMatrix * world);
    out.worldY = world.y;
    return out;
}

// Encoded height: (shadowTopY - worldY) / shadowFar, decoded receiver-side
// from shadowParams.
@fragment
fn fs(in: VertexOutput) -> @location(0) vec4f {
    let enc = clamp((shadowTopY - in.worldY) / shadowFar, 0.0, 1.0);
    return vec4f(enc, enc, enc, 1.0);
}
