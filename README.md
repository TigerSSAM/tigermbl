# 스마트폰으로 실험하자!

중학교 1학년 과학(2022 개정) 수업용 웹앱. 학생이 자기 스마트폰 센서(가속도, 자이로, 방위, 마이크, 카메라)로 실험한다.
정적 사이트(HTML + CSS + 바닐라 JS 모듈, 빌드 도구 없음)이고 GitHub Pages(HTTPS)에 올려 쓴다. 서버와 데이터베이스는 없다.

## 폴더 구조

```
index.html          첫 화면(실험 목록)
qr.html?id=N        QR 화면 (id=check 이면 센서 점검 QR)
exp.html?id=N       실험 페이지(폰 전용)
check.html          센서 점검 페이지(폰 전용)
teacher.html        교사용 수업 안내(성취기준, 지도 팁, 예상 결과, 문제 해결, 개인정보)
checklist.html      실제 폰 점검표(아이폰 Safari, 갤럭시 크롬, 삼성 인터넷) — 결과는 그 기기에만 저장
.nojekyll           GitHub Pages가 파일을 그대로 쓰게 함
css/style.css
js/data/experiments.js   실험 8개의 내용(목표, 준비물, 방법, 안전, 질문)
js/data/teacher.js       교사용 안내 내용(성취기준 원문, 실험별 지도 팁·예상 결과·문제 해결)
js/data/checklist.js     실제 폰 점검표 항목
js/gate/                 권한 허용 창(gate.js)과 브라우저별 해제 방법(help.js)
js/frame/                실험 화면 공통 틀(frame.js)과 기록/CSV(records.js)
js/sensors/              motion(가속도·자이로·축 보정), orientation(방위), pointing(카메라가 향하는 방위·고도), media(카메라·마이크), audio, frame-sampler(밝기·노출 고정·사진)
js/experiments/kit.js    실험 모듈 공통 도구(화면 조각, 이동평균, 구간 나누기, 동작 센서 구독)
js/experiments/expN.js   실험별 측정·결과 화면(2단계: 1, 4, 5, 6, 7 / 3단계: 2 / 4단계: 3, 8)
js/experiments/basic.js  [예비] 기본 측정 — 전용 모듈을 불러오지 못할 때만 쓰임(지금은 모든 실험에 전용 모듈이 있음)
js/lib/                  공통 도구(dom, device, storage, qr, chart, spectrogram, csv, wakelock, entry, ui, icons)
js/pages/                페이지별 시작 코드
```

외부 라이브러리(jsdelivr): QR 생성 `qrcode-generator@1.4.4`(브라우저 안에서 생성), 그래프 `uplot@1.6.30`, 글꼴 Pretendard.

## GitHub Pages에 올리기

### 방법 1. 웹에서 올리기(명령어 없이)

1. github.com에 로그인 → 오른쪽 위 **+** → **New repository**
2. 이름(예: `phone-science`)을 쓰고 **Public**을 고른 뒤 **Create repository**
3. 새 저장소 화면에서 **uploading an existing file**을 누르고, 아래 항목을 끌어다 놓는다.
   `index.html`, `qr.html`, `exp.html`, `check.html`, `.nojekyll`, `css` 폴더, `js` 폴더
   (`.claude` 폴더와 `README.md`는 올리지 않아도 된다)
4. 아래 **Commit changes**
5. 저장소 **Settings → Pages** → Source: **Deploy from a branch** → Branch: **main**, 폴더 **/(root)** → **Save**
6. 1∼2분 뒤 `https://<깃허브아이디>.github.io/phone-science/` 로 접속한다.

### 방법 2. git 명령으로 올리기

```powershell
git init -b main
git add index.html qr.html exp.html check.html .nojekyll css js README.md
git commit -m "1단계: 사이트 골격, QR, 권한 허용 창, 센서 점검"
git remote add origin https://github.com/<깃허브아이디>/phone-science.git
git push -u origin main
```

그다음 방법 1의 5∼6번과 같이 Pages를 켠다.

> 센서, 카메라, 마이크는 **https 주소에서만** 동작한다. 폰 확인은 반드시 `https://….github.io/…` 주소로 한다.
> 고친 파일을 다시 올린 뒤 폰에 예전 화면이 보이면 새로고침하거나 몇 분 기다린다(GitHub Pages 캐시는 최대 10분).

## 개발 단계

1. 사이트 골격, 실험 목록, QR 화면, 실험 페이지 공통 틀, 권한 허용 창, 센서 점검 페이지 ✓
2. 동작 센서 실험(1, 4, 5, 6, 7) ✓
3. 마이크 실험(2) ✓
4. 카메라 실험(3, 8) ✓
5. 실제 폰 점검표와 교사용 수업 안내 페이지 ← **지금**

실험별 전용 모듈은 `js/experiments/expN.js`로 만들고 `js/pages/exp.js`의 `MODULES`에 등록한다.
모듈 형식은 `js/frame/frame.js` 맨 위 주석에 있다.

## 지키는 것

- 학생 이름, 소리, 사진은 서버로 보내지 않는다. 기록은 각 폰의 localStorage, 사진은 IndexedDB에만 저장한다.
- 녹음 파일은 만들지 않는다(소리는 세기·주파수 분석값만 계산).
- 실험 페이지를 벗어나면(pagehide) 센서 구독과 카메라·마이크 트랙을 모두 해제한다.
