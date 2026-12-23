import { label as msg, bindText } from '../i18n/index.js';
import { $, h, chars, dialog, closeModal, submit, icon, toast } from '../components/ui.js';
import { profileFields, setupProfile, secretField, togglePassword, invalid } from '../components/forms.js';
import { send } from '../api.js';
import { session, setUser, admin } from '../state/session.js';
import { go, parse, accountHome } from '../router.js';

const studentField = `<label class="field"><span><span class="ui-label" data-msg="studentNo">学号</span></span><input name="studentNo" inputmode="numeric" autocomplete="username" data-local-placeholder="enterStudentNo" placeholder="请输入 8 至 12 位学号"></label>`;
const feedback = '<p class="feedback" role="alert"></p>';
const submitButton = (name) =>
  `${feedback}<button class="btn primary submit-wide" type="submit">${msg(name)}</button>`;
const sampleUsers = () => [
  ...(session.englishDemo ? [[session.englishDemo, 'Emily Chen']] : []),
  ['20260001', '林禾'],
  ['20260002', '周宁'],
  ['20260003', '陈晓'],
  ...(session.localAdmin ? [[session.localAdmin.studentNo, '管理员']] : []),
];

function showRecovery(view, code, isNew) {
  const modal = dialog(
    '请保存一次性恢复码',
    `<p class="dialog-copy">${msg(isNew ? 'accountCreated' : 'passwordReset')}${msg('codeNote')}</p>
    <div class="recovery-code"><code>${h(code)}</code><button type="button" class="text-btn"><span class="ui-label" data-msg="copy">复制</span></button></div>
    <button class="btn primary submit-wide" type="button" data-done><span class="ui-label" data-msg="savedCode">我已保存</span></button>`,
  );
  $('.modal-top button', modal).hidden = true;
  view.on(modal, 'cancel', (e) => e.preventDefault());
  $('.recovery-code button', modal).onclick = async (e) => {
    const b = e.currentTarget;
    try {
      await navigator.clipboard.writeText(code);
      bindText(b, 'copied');
    } catch {
      bindText(b, 'manualCopy');
    }
  };
  $('[data-done]', modal).onclick = () => {
    closeModal();
    go(isNew ? accountHome() : '#/login', true);
  };
}

export async function auth(view) {
  const register = view.page === 'register',
    recover = view.page === 'recover';
  const heading = register ? '创建账号' : recover ? '找回密码' : '登录课间';
  const next = view.query.get('next');
  const target =
    parse(next) && !['login', 'recover', 'register', 'admin'].includes(parse(next).page) ? next : null;
  const passwordFields = `${secretField(recover ? 'newPassword' : 'password', recover ? '新密码' : '密码', '8 至 64 位')}
    ${secretField('confirmPassword', '确认密码', '再次输入密码')}`;
  const login = `${studentField}${secretField()}
    <div class="actions spread login-options"><label><input type="checkbox" name="remember"><span class="ui-label" data-msg="remember">记住我</span></label>
      <a class="text-btn" href="#/recover"><span class="ui-label" data-msg="forgot">忘记密码</span></a></div>
    ${submitButton('登录')}
    <p class="auth-footer"><span class="ui-label" data-msg="noAccount">还没有账号？</span> <a class="text-btn" href="#/register"><span class="ui-label" data-msg="signupLink">立即注册</span></a></p>
    <details class="demo"><summary>${icon('users', 17)}<span class="ui-label" data-msg="quickLogin">快速填入体验账号</span> ${icon('down', 15)}</summary>
      <div class="demo-choices">${sampleUsers()
        .map(
          ([id, n]) =>
            `<button data-no="${id}" type="button">${id === session.localAdmin?.studentNo ? msg('administrator') : h(n)}<small>${id}</small></button>`,
        )
        .join('')}</div>
    </details>`;
  const recovery = `${studentField}
    <label class="field"><span><span class="ui-label" data-msg="code">恢复码</span></span><input name="recoveryCode" autocomplete="off" data-local-placeholder="codeHint" placeholder="注册或上次重设密码时保存的恢复码"></label>
    ${passwordFields}${submitButton('重设密码')}
    <a class="text-btn" href="#/login"><span class="ui-label" data-msg="backLogin">返回登录</span></a>`;
  const signup = `<div class="form-columns"><div class="stack">${studentField}${passwordFields}</div>
    <div class="stack">${register ? profileFields() : ''}</div></div>
    ${submitButton('注册并登录')}<p class="auth-footer"><span class="ui-label" data-msg="existing">已有账号？</span> <a class="text-btn" href="#/login"><span class="ui-label" data-msg="goLogin">前往登录</span></a></p>`;
  view.main.innerHTML = `<section class="auth panel ${register ? 'register' : ''}">
    ${register ? '' : `<aside class="auth-art"><h2><span class="ui-label" data-msg="signWelcome">你好，荔园！</span></h2><p><span class="ui-label" data-msg="welcomeNote">在课间，和深大同学分享日常。</span></p></aside>`}
    <div class="auth-body"><h1>${msg(heading)}</h1>
      <p class="muted"><span class="ui-label" data-msg="aboutSite">深圳大学非官方课程项目，请使用模拟信息。</span></p>
      <form class="stack" novalidate>${register ? signup : recover ? recovery : login}</form>
    </div></section>`;
  const form = $('form', view.main);
  const fields = form.elements;
  const profile = register ? setupProfile(view, form) : null;
  view.actions.togglePassword = togglePassword;
  form.onclick = (e) => {
    const sample = e.target.closest('[data-no]');
    if (!sample) return;
    fields.studentNo.value = sample.dataset.no;
    fields.password.value =
      sample.dataset.no === session.localAdmin?.studentNo ? session.localAdmin.password : 'Campus@2026';
    sample.closest('details').open = false;
    $('[type=submit]', form).focus();
  };
  form.onsubmit = (e) => {
    e.preventDefault();
    submit(form, async () => {
      const studentNo = fields.studentNo.value.trim();
      if (!/^\d{8,12}$/.test(studentNo)) invalid('studentNo', '学号为 8 至 12 位数字');
      const key = recover ? 'newPassword' : 'password';
      const password = fields[key].value;
      if (!password) invalid(key, '请输入密码');
      const opts = { signal: view.signal };
      if (register || recover) {
        if (chars(password) < 8 || chars(password) > 64) invalid(key, '密码需为 8 至 64 位');
        const confirmPassword = fields.confirmPassword.value;
        if (confirmPassword !== password) invalid('confirmPassword', '两次输入的密码不一致');
        let data;
        if (register) {
          const info = await profile();
          const body = new FormData();
          for (const [k, v] of Object.entries({ studentNo, password, confirmPassword, ...info }))
            body.append(k, Array.isArray(v) ? JSON.stringify(v) : v);
          data = await send('/auth/register', body, 'POST', opts);
          setUser(data.user);
        } else {
          const recoveryCode = fields.recoveryCode.value.trim();
          if (!recoveryCode) invalid('recoveryCode', '请输入恢复码');
          data = await send(
            '/auth/recover',
            { studentNo, newPassword: password, confirmPassword, recoveryCode },
            'POST',
            opts,
          );
        }
        showRecovery(view, data.recoveryCode, register);
        return;
      }
      const result = await send(
        '/auth/login',
        { studentNo, password, remember: fields.remember.checked },
        'POST',
        opts,
      );
      setUser(result.user);
      toast('登录成功');
      go(admin() ? accountHome() : target || accountHome(), true);
    });
  };
}
