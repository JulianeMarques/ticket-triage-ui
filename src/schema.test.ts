import { describe, expect, it } from 'vitest';
import { validate } from './schema';
import type { Schema } from './schema';

const schema: Schema = {
    type: 'object',
    required: ['name', 'score'],
    additionalProperties: false,
    properties: {
        name: { type: 'string', minLength: 1 },
        score: { type: 'number', minimum: 0, maximum: 1 },
        tags: { type: 'array', items: { type: 'string' } },
    },
};

const paths = (issues: { path: string }[]) => issues.map((issue) => issue.path);

describe('validate', () => {
    it('returns no issues for a payload that satisfies the schema', () => {
        expect(validate({ name: 'billing', score: 0.8, tags: ['charged'] }, schema)).toEqual([]);
    });

    it('reports a missing required field by path', () => {
        const issues = validate({ name: 'billing' }, schema);
        expect(issues).toEqual([{ path: '$.score', message: 'required, but missing' }]);
    });

    it('reports a value outside an enum', () => {
        const enumSchema: Schema = { enum: ['billing', 'access', null] };
        expect(validate('refunds', enumSchema)[0].message).toContain('expected one of');
        expect(validate(null, enumSchema)).toEqual([]);
    });

    it('reports a number above the maximum and below the minimum', () => {
        expect(paths(validate({ name: 'a', score: 1.4 }, schema))).toEqual(['$.score']);
        expect(validate({ name: 'a', score: -0.1 }, schema)[0].message).toBe('expected 0 or more, received -0.1');
    });

    it('reports an empty string against minLength', () => {
        expect(validate({ name: '', score: 0.5 }, schema)[0].message).toBe('expected at least 1 character, received 0');
    });

    it('reports an unexpected property when additionalProperties is false', () => {
        const issues = validate({ name: 'a', score: 0.5, note: 'x' }, schema);
        expect(issues).toEqual([{ path: '$.note', message: 'unexpected property' }]);
    });

    it('stops at the type instead of cascading into its fields', () => {
        expect(validate('routed', schema)).toEqual([{ path: '$', message: 'expected object, received string "routed"' }]);
        expect(validate(null, schema)).toEqual([{ path: '$', message: 'expected object, received null' }]);
        expect(validate([], schema)).toEqual([{ path: '$', message: 'expected object, received array' }]);
    });

    it('accepts more than one declared type', () => {
        const nullable: Schema = { type: ['string', 'null'], minLength: 1 };
        expect(validate(null, nullable)).toEqual([]);
        expect(validate('', nullable)).toHaveLength(1);
    });

    it('walks array items with an index in the path', () => {
        const issues = validate({ name: 'a', score: 0.5, tags: ['ok', 7] }, schema);
        expect(paths(issues)).toEqual(['$.tags[1]']);
    });
});
