import { createCodeMirrorStyleTheme } from '@/components/SQLEditor/utils';

describe('createCodeMirrorStyleTheme', () => {
  it('returns the same theme for the same height', () => {
    expect(createCodeMirrorStyleTheme('150px')).toBe(
      createCodeMirrorStyleTheme('150px'),
    );
    expect(createCodeMirrorStyleTheme()).toBe(createCodeMirrorStyleTheme());
    expect(createCodeMirrorStyleTheme('150px')).not.toBe(
      createCodeMirrorStyleTheme(),
    );
  });
});
