import { isCampusEvent } from './eventUtils';

describe('isCampusEvent', () => {
    it('is true only for Student Affairs events', () => {
        expect(isCampusEvent({ clubId: 'campus' })).toBe(true);
        expect(isCampusEvent({ clubId: 'c1' })).toBe(false);
        expect(isCampusEvent({ clubId: 'unassigned' })).toBe(false);
        expect(isCampusEvent({})).toBe(false);
        expect(isCampusEvent(null)).toBe(false);
    });
});
