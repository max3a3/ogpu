// Trivial fullscreen gradient (gamelib example background).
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

@fragment
fn fs(in: VertexOutput) -> @location(0) vec4f {
    let c = mix(vec3f(0.05, 0.07, 0.12), vec3f(0.16, 0.22, 0.34), in.uv.y);
    return vec4f(c, 1.0);
}
