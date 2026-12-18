/**
 * A small, dependency-free JSON Schema subset: enough to describe the classifier
 * output and to reject a payload field by field, with a path for every problem.
 *
 * Supported keywords: type, enum, minLength, minimum, maximum, required,
 * properties, additionalProperties, items. Unknown keywords are ignored, as a
 * JSON Schema validator would ignore annotations it does not implement.
 */

export type ValidationIssue = { path: string; message: string };

export type SchemaType = 'object' | 'array' | 'string' | 'number' | 'boolean' | 'null';

export type Schema = {
    type?: SchemaType | SchemaType[];
    enum?: readonly unknown[];
    minLength?: number;
    minimum?: number;
    maximum?: number;
    required?: readonly string[];
    properties?: Record<string, Schema>;
    additionalProperties?: boolean;
    items?: Schema;
};

function matchesType(value: unknown, type: SchemaType): boolean {
    switch (type) {
        case 'null':
            return value === null;
        case 'array':
            return Array.isArray(value);
        case 'object':
            return typeof value === 'object' && value !== null && !Array.isArray(value);
        case 'number':
            return typeof value === 'number' && Number.isFinite(value);
        case 'string':
            return typeof value === 'string';
        case 'boolean':
            return typeof value === 'boolean';
    }
}

function describe(value: unknown): string {
    if (value === null) return 'null';
    if (Array.isArray(value)) return 'array';
    if (typeof value === 'string') return 'string ' + JSON.stringify(value);
    if (typeof value === 'number' && !Number.isFinite(value)) return 'number ' + String(value);
    if (typeof value === 'object') return 'object';
    return typeof value + ' ' + JSON.stringify(value);
}

export function validate(value: unknown, schema: Schema, path = '$'): ValidationIssue[] {
    const issues: ValidationIssue[] = [];
    const types: SchemaType[] = schema.type === undefined ? [] : Array.isArray(schema.type) ? schema.type : [schema.type];

    if (types.length > 0 && !types.some((type) => matchesType(value, type))) {
        issues.push({ path, message: 'expected ' + types.join(' or ') + ', received ' + describe(value) });
        return issues;
    }

    if (schema.enum && !schema.enum.some((option) => Object.is(option, value))) {
        issues.push({
            path,
            message: 'expected one of ' + schema.enum.map((option) => JSON.stringify(option)).join(', ') + '; received ' + JSON.stringify(value),
        });
    }

    if (typeof value === 'string' && schema.minLength !== undefined && value.length < schema.minLength) {
        issues.push({
            path,
            message: 'expected at least ' + schema.minLength + (schema.minLength === 1 ? ' character' : ' characters') + ', received ' + value.length,
        });
    }

    if (typeof value === 'number') {
        if (schema.minimum !== undefined && value < schema.minimum) {
            issues.push({ path, message: 'expected ' + schema.minimum + ' or more, received ' + value });
        }
        if (schema.maximum !== undefined && value > schema.maximum) {
            issues.push({ path, message: 'expected ' + schema.maximum + ' or less, received ' + value });
        }
    }

    if (matchesType(value, 'object')) {
        const record = value as Record<string, unknown>;
        const properties = schema.properties ?? {};
        for (const key of schema.required ?? []) {
            if (!(key in record)) issues.push({ path: path + '.' + key, message: 'required, but missing' });
        }
        for (const key of Object.keys(properties)) {
            if (key in record) issues.push(...validate(record[key], properties[key], path + '.' + key));
        }
        if (schema.additionalProperties === false) {
            for (const key of Object.keys(record)) {
                if (!(key in properties)) issues.push({ path: path + '.' + key, message: 'unexpected property' });
            }
        }
    }

    if (Array.isArray(value) && schema.items) {
        const items = schema.items;
        value.forEach((item, index) => issues.push(...validate(item, items, path + '[' + index + ']')));
    }

    return issues;
}
