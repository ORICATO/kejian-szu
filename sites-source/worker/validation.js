const settings = {
  studentNo: /^\d{8,12}$/,
  maxAvatar: 2 * 1024 * 1024,
  maxImage: 5 * 1024 * 1024,
  maxMedia: 9,
  batch: 10,
  maxPage: 50,
  sessionHours: 12,
  rememberHours: 7 * 24,
  history: 20,
  interestWeight: 3,
  historyCap: 3,
  suggestions: 5,
};

class HttpError extends Error {
  constructor(status, code, message, field) {
    super(message);
    Object.assign(this, { status, code, field });
  }
}

function check(condition, message, field) {
  if (!condition) throw new HttpError(400, 'INVALID', message, field);
}
function missing(message = '动态不存在或已不可见') {
  throw new HttpError(404, 'NOT_FOUND', message);
}
function forbidden(message = '当前账号无权执行此操作') {
  throw new HttpError(403, 'FORBIDDEN', message);
}
function requireRole(req, role = 'student') {
  if (!req.user) throw new HttpError(401, 'LOGIN_REQUIRED', '请先登录');
  if (req.user.role !== role) forbidden();
  return req.user.id;
}
function viewer(req) {
  return req.user?.role === 'student' ? req.user.id : 0;
}
function numeric(value, min = 1, max = Number.MAX_SAFE_INTEGER) {
  check(
    ['string', 'number'].includes(typeof value) &&
      /^\d+$/.test(value) &&
      Number.isSafeInteger(Number(value)) &&
      value >= min &&
      value <= max,
    '编号或数量不正确',
  );
  return Number(value);
}
function pageOptions(query) {
  const size = numeric(query.limit ?? settings.batch, 1, settings.maxPage);
  const position = query.cursor;
  if (position === undefined) return { size };
  check(typeof position === 'string' && /^\d+-\d+$/.test(position), '分页位置不正确');
  const [stamp, lastId] = position.split('-');
  return { size, stamp: numeric(stamp, 0), lastId: numeric(lastId) };
}
function page(items, size, key = (r) => r.createdAt) {
  const more = items.length > size;
  if (more) items.length = size;
  const last = items.at(-1);
  return { items, nextCursor: more ? key(last) + '-' + last.id : null };
}

function text(value, field, name, min, max) {
  check(typeof value === 'string', name + '格式不正确', field);
  const clean = value.trim();
  const n = Array.from(clean).length;
  check(
    !clean.includes('\0') && n >= min && n <= max,
    min ? `${name}需要 ${min} 至 ${max} 个字` : `${name}最多 ${max} 个字`,
    field,
  );
  return clean;
}
function tags(input, field = 'tags') {
  let list = input;
  if (typeof list === 'string') {
    try {
      list = JSON.parse(list);
    } catch {
      list = null;
    }
  }
  check(Array.isArray(list), '请选择有效标签', field);
  const names = list.map((item) => {
    check(typeof item === 'string', '标签格式不正确', field);
    return text(item.trim().replace(/^#+/, ''), field, '标签', 1, 16);
  });
  const unique = [...new Set(names)];
  check(unique.length <= 5, '最多选择 5 个标签', field);
  return unique;
}
function scope(value, field = 'visibility') {
  check(['public', 'friends', 'private'].includes(value), '请选择正确的可见范围', field);
  return value;
}
function studentNumber(value) {
  check(typeof value === 'string' && settings.studentNo.test(value), '学号为 8 至 12 位数字', 'studentNo');
  return value;
}
function password(value, confirm, field = 'password') {
  check(
    typeof value === 'string' && [...value].length >= 8 && [...value].length <= 64,
    '密码需为 8 至 64 位',
    field,
  );
  check(confirm === value, '两次输入的密码不一致', 'confirmPassword');
  return value;
}
