// 권한을 거부했을 때 다시 허용하는 방법(브라우저별)
// ※ 메뉴 이름은 실제 기기(아이폰 Safari, 갤럭시 크롬, 삼성 인터넷)에서 확인해 맞게 고친다.
import { h } from '../lib/dom.js';
import { browserKind } from '../lib/device.js';

const NAME = { motion: '동작 센서', orientation: '동작 센서', camera: '카메라', mic: '마이크' };

function guide(key, reason, kind = browserKind()) {
  const X = NAME[key];
  const isMotion = key === 'motion' || key === 'orientation';
  const RELOAD = '아래 [새로고침] 버튼을 눌러요.';

  if (reason === 'unsupported') {
    return {
      title: '이 브라우저에서는 쓸 수 없어요',
      steps: kind.startsWith('ios')
        ? ['아이폰에서는 Safari로 이 주소를 열어 주세요.']
        : ['크롬이나 삼성 인터넷으로 이 주소를 열어 주세요.'],
      notes: [],
    };
  }
  if (reason === 'busy') {
    return {
      title: `${X}를 다른 앱이 쓰고 있어요`,
      steps: [`카메라 앱, 영상 통화 앱처럼 ${X}를 쓰는 앱을 모두 닫아요.`, '이 화면으로 돌아와 [다시 허용하기]를 눌러요.'],
      notes: ['그래도 안 되면 폰을 다시 켠 뒤 QR 코드를 다시 찍어요.'],
    };
  }
  if (reason === 'nodevice') {
    return {
      title: `${X}를 찾을 수 없어요`,
      steps: [`이 폰에서 ${X}가 동작하는지 기본 앱으로 확인해 보세요.`, '다른 폰으로 실험해 주세요.'],
      notes: [],
    };
  }

  switch (kind) {
    case 'ios-safari':
      if (isMotion) {
        return {
          title: '아이폰에서 동작 센서를 다시 허용하는 방법',
          steps: [
            'Safari를 완전히 닫아요. 화면 아래 끝에서 위로 천천히 쓸어 올려 앱 목록을 연 다음, Safari 화면을 위로 밀어 올려 닫아요.',
            'Safari를 다시 열고 QR 코드를 다시 찍어요.',
            '[허용하기]를 누르고, 뜨는 창에서 [허용]을 눌러요.',
          ],
          notes: ['그래도 안 되면 설정 앱 → 앱 → Safari에서 "동작 및 방향 접근"이 켜져 있는지 확인해요. (iOS 버전에 따라 이 메뉴가 없을 수 있어요.)'],
        };
      }
      return {
        title: `아이폰에서 ${X}를 다시 허용하는 방법`,
        steps: [
          '주소창 왼쪽의 [가가] 버튼(또는 페이지 메뉴 버튼)을 눌러요.',
          '[웹 사이트 설정]을 눌러요.',
          `[${X}]를 [허용]으로 바꿔요.`,
          RELOAD,
        ],
        notes: [`메뉴가 보이지 않으면 설정 앱 → 앱 → Safari → ${X}에서 [허용] 또는 [확인]으로 바꿔요.`],
      };

    case 'ios-other':
      return {
        title: `아이폰에서 ${X}를 다시 허용하는 방법`,
        steps: [
          '아이폰에서는 Safari로 여는 것이 가장 잘 돼요. 주소를 복사해 Safari 주소창에 붙여 넣으세요.',
          isMotion ? '지금 브라우저를 계속 쓰려면, 앱을 완전히 닫았다가 다시 열고 QR 코드를 다시 찍어요.'
            : `지금 브라우저를 계속 쓰려면, 설정 앱에서 지금 쓰는 브라우저 앱을 찾아 [${X}]를 켜요.`,
          RELOAD,
        ],
        notes: [],
      };

    case 'android-chrome':
      return {
        title: `크롬에서 ${X}를 다시 허용하는 방법`,
        steps: [
          '주소창 왼쪽의 아이콘(조절 모양 또는 자물쇠 모양)을 눌러요.',
          isMotion ? '[권한] 또는 [사이트 설정]에서 [동작 센서]를 [허용]으로 바꿔요.'
            : `[권한]에서 [${X}]를 [허용]으로 바꿔요. 보이지 않으면 [사이트 설정]을 눌러요.`,
          RELOAD,
        ],
        notes: [isMotion
          ? '목록에 동작 센서가 없으면 크롬 메뉴(⋮) → 설정 → 사이트 설정 → 동작 센서에서 [허용]으로 바꿔요.'
          : `그래도 안 되면 휴대폰 설정 → 애플리케이션 → Chrome → 권한 → ${X}를 [허용]으로 바꿔요.`],
      };

    case 'samsung':
      return {
        title: `삼성 인터넷에서 ${X}를 다시 허용하는 방법`,
        steps: [
          '주소창 왼쪽의 자물쇠 아이콘을 눌러요.',
          `[권한](또는 [사이트 권한])에서 [${X}]를 [허용]으로 바꿔요.`,
          RELOAD,
        ],
        notes: [isMotion
          ? '보이지 않으면 메뉴(≡) → 설정에서 [사이트 권한]을 찾아 동작 센서를 허용해요. 크롬으로 열어도 돼요.'
          : `그래도 안 되면 휴대폰 설정 → 애플리케이션 → 삼성 인터넷 → 권한 → ${X}를 [허용]으로 바꿔요.`],
      };

    default:
      return {
        title: `${X}를 다시 허용하는 방법`,
        steps: [
          '안드로이드는 크롬이나 삼성 인터넷, 아이폰은 Safari로 열어 주세요.',
          `지금 브라우저를 쓰려면, 브라우저의 사이트 설정에서 [${X}] 권한을 허용해요.`,
          RELOAD,
        ],
        notes: [],
      };
  }
}

// 점검표에서 브라우저별 안내 문구를 비교할 때 쓴다
export function guideFor(key, reason = 'denied', kind = browserKind()) {
  return guide(key, reason, kind);
}

export function helpFor(key, reason) {
  const g = guide(key, reason);
  return h('div', { class: 'help' },
    h('h4', null, g.title),
    h('ol', null, g.steps.map((s) => h('li', null, s))),
    g.notes.map((n) => h('p', null, n)),
    h('p', null, '설정을 바꾸고 이 화면으로 돌아오면 자동으로 다시 확인해요.'),
    h('div', { class: 'row', style: { marginTop: '10px' } },
      h('button', { class: 'btn btn-sm', type: 'button', onClick: () => location.reload() }, '새로고침')));
}
