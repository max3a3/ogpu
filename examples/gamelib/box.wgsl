// validate-prepend: ../../src/core/engine.wgsl
// Minimal lit box for the gamelib example (proves ?raw WGSL through gamelib's sibling example).
struct Vertex {
    @location(0) position: vec3f,
    @location(1) normal: vec3f,
    @location(2) uv: vec2f,
}

struct VertexOutput {
    @builtin(position) position: vec4f,
    @location(0) normal: vec3f,
}

@vertex
fn vs(in: Vertex) -> VertexOutput {
    var out: VertexOutput;
    let world = object.modelMatrix * vec4f(in.position, 1.0);
    out.position = camera.projectionMatrix * (camera.viewMatrix * world);
    out.normal = object.normalMatrix * in.normal;
    return out;
}

@fragment
fn fs(in: VertexOutput) -> @location(0) vec4f {
    let n = normalize(in.normal);
    let l = normalize(vec3f(0.4, 0.8, 0.3));
    let c = vec3f(0.75, 0.45, 0.2) * (0.25 + 0.75 * max(dot(n, l), 0.0));
    return vec4f(c, 1.0);
}
