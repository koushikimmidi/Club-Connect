import { parseCsv } from './csv';

describe('parseCsv', () => {
  it('handles quotes, commas and newlines inside quotes, CRLF and blank lines', () => {
    const text = 'name,location,capacity\r\n"Hall, A","Main ""Block""\nFloor 2",120\r\n\r\nLab,West,40\n';
    expect(parseCsv(text)).toEqual([
      ['name', 'location', 'capacity'],
      ['Hall, A', 'Main "Block"\nFloor 2', '120'],
      ['Lab', 'West', '40'],
    ]);
  });
  it('trims cells and ignores trailing empty rows', () => {
    expect(parseCsv(' a , b \n\n')).toEqual([['a', 'b']]);
  });
});
