import { truncates } from 'bcryptjs';
import { z } from 'zod';

// Only constrain new credentials. Existing passwords must remain usable for rotation.
export const newPasswordSchema = z.string().min(12).refine((value) => !truncates(value), {
  message: '密码按 UTF-8 编码不能超过 72 字节',
});
