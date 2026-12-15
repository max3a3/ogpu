// Build the plain (non-instanced) variant of a mesh shader: strip the
// __INST_ATTRS__ block and replace the __INST_BODY__ block with `plainBody`
// (which must define the same `model` variable the shared code below uses).

export function plainVariant(source, plainBody, label = 'shader') {
    if (!source.includes('//__INST_ATTRS_BEGIN__') || !source.includes('//__INST_BODY_BEGIN__')) {
        throw new Error(`${label}: instanced markers missing from shader source`);
    }
    return source
        .replace(/\/\/__INST_ATTRS_BEGIN__[\s\S]*?\/\/__INST_ATTRS_END__/, '')
        .replace(/\/\/__INST_BODY_BEGIN__[\s\S]*?\/\/__INST_BODY_END__/, plainBody);
}
