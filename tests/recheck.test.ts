// 复查期间的临时诊断文件，可安全删除。
// 保留一条断言，避免 vitest 因"文件里没有测试"而报错。
import { describe, expect, it } from 'vitest';

describe('temporary probe', () => {
  it('is a placeholder', () => {
    expect(true).toBe(true);
  });
});
