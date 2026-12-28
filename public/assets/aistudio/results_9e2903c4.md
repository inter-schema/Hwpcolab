# Temp 저장소 리눅스 빌드·동작 검증 결과 (3차)

- 대상: `inter-schema/temp` HEAD `f8f8225fc2523182c997274722b3e745ede2fd55` (HOP-Claw v0.2.3, 2차와 동일 HEAD, 새 커밋 없음)
- 검증일: 2026-11-27 (KST)
- 작업 폴더: `~/workspace/temp-linux-build-verification/`
- **전체 판정: Fail (빌드·기동 성공, 그러나 필수 동작 항목 4건 Fail)**
- 테스트 데이터: 더미 HWPX(`~/workspace/zai-dummy-test/dummy-test.hwpx`)만 사용. 개인 파일 열지 않음. 라이브 AI 호출 없음 (AI 패널 전송은 키 없이 시도돼 네트워크 오류로 끝남).
- 이전 실행 결과는 `results-2026-11-27-1401.md` / `results-2026-11-27-1401.json`으로 보존됨. 2차 로그는 `logs/`에 그대로 있음.
- 실행 환경: Xvfb `:99` 1440x920, 스크린샷 ffmpeg x11grab, 입력 합성은 python-xlib XTest (DOM 입력 대조 테스트로 합성 키 입력이 정상 동작함을 확인함).

## 1. libzstd1 다운그레이드: 성공 (사용자 승인)

- 변경 전: `libzstd1 1.5.5+dfsg2-2build1.1+hatch2`, 변경 후: stock `1.5.5+dfsg2-2build1.1` (noble-updates).
- 백업 (새 폴더, hatch2 기준): `~/workspace/backups/libzstd1-2026-11-27/` — `libzstd.so.1.5.5` 원본 (SHA256 `82f62dffa519bd76d39c2ff11eb2fff63bbb6aa5b53666392fb14d6069648172`), `dpkg-l.txt`, `apt-cache-policy-libzstd1.txt`, `dpkg-status-libzstd1.txt`, `libzstd.so.1.5.5.sha256`.
- 절차: `apt-get update` (exit 0, 13초) → `apt-get install -y --allow-downgrades libzstd1=1.5.5+dfsg2-2build1.1` (exit 0). 로그: `logs/apt-update-3rd.log`, `logs/libzstd1-downgrade.log`.
- 검증: `apt-get check` exit 0, `dpkg --audit` exit 0, `apt-cache policy libzstd1`이 stock을 가리킴.
- 원복 방법: 백업 폴더의 `libzstd.so.1.5.5`를 `/usr/lib/x86_64-linux-gnu/`에 되돌리거나, hatch2 패키지는 apt 저장소에 없으므로 파일 되돌리기가 현실적 경로.

## 2. dev 패키지 4개 설치: 성공

- `apt-get install -y libwebkit2gtk-4.1-dev libgtk-3-dev libayatana-appindicator3-dev librsvg2-dev` (exit 0). 로그: `logs/apt-install-dev-packages-3rd.log`.
- 설치된 버전: `libwebkit2gtk-4.1-dev 2.52.6-0ubuntu0.24.04.2`, `libgtk-3-dev 3.24.41-4ubuntu1.3`, `libayatana-appindicator3-dev 0.5.93-1build3`, `librsvg2-dev 2.58.0+dfsg-1ubuntu0.1` (+ 전이 의존성 `libzstd-dev 1.5.5+dfsg2-2build1.1` 포함).
- 확인: `pkg-config --modversion gdk-3.0` = 3.24.41, `javascriptcoregtk-4.1` = 2.52.6, `ayatana-appindicator3-0.1` 존재.

## 3. 소스 트리 상태: 2차와 동일 (변경 없음)

- `git status` (worktree `src/`): 수정 68, 삭제 3, 미추적 4 — 2차 검증 상태와 동일. 임의로 파일을 고치지 않음.
- 재구성 검증은 2차에서 완료됨 (79개 파일 전수 SHA 대조, 불일치 0건).

## 4. 빌드 결과: Pass (처음 나온 Tauri 산출물)

### 4.1 프론트엔드 (TypeScript strict) — Pass
- `tsconfig.json`은 `"strict": true`. `npm run tauri build`의 `beforeBuildCommand (npm run build = tsc && vite build)`가 통과했으므로 tsc·vite 모두 Pass. (2차 단독 측정: `tsc --noEmit` exit 0, 에러 0건.)

### 4.2 백엔드 (Rust) — Pass
- `cargo test`는 3차에서 다시 돌리지 않음. 트리가 2차와 동일하고, 릴리스 빌드가 전 크레이트를 컴파일했으므로 2차 측정 (`cargo clippy --workspace` exit 0, `cargo test --workspace --exclude hop-claw` **164 passed, 0 failed**)을 그대로 인용함.
- 릴리스 빌드 경고 1건: `src-tauri/src/commands/document.rs:417` `unused_mut` (경고일 뿐, 빌드 통과).

### 4.3 Tauri 리눅스 빌드 — Pass
- `npm run tauri build`: **exit 0**, 릴리스 프로파일 13분 09초. 로그: `logs/tauri-build-3rd.log`.
- 산출물 (`src/target/release/bundle/`, `src/target/release/hop-claw`):

| 산출물 | 크기 (바이트) | SHA256 |
|---|---|---|
| `bundle/deb/HOP-Claw_0.2.3_amd64.deb` | 13,831,248 | `24f5cb7ba53bca9814ba9797f1400784fdeed770c5b8ed959d4561b37478a60f` |
| `bundle/rpm/HOP-Claw-0.2.3-1.x86_64.rpm` | 13,835,975 | `d3f921435e647728c1b90a8d5a8dfc076030ef204e24a68c0c6daa94ed68616a` |
| `bundle/appimage/HOP-Claw_0.2.3_amd64.AppImage` | 91,658,744 | `3164daddc9a500156aafbb2773a7fc6abd9c47ff638bcd651acf7dbd0c98c3aa` |
| `target/release/hop-claw` (바이너리) | 29,464,616 | `16bb05f74ea694727d6839ff479fe5a7fa48b7c9416ad5ab3068e5a7706f3bfe` |

## 5. 실행 검증 (Xvfb, 바이너리 직접 실행)

- 실행: `src/target/release/hop-claw`를 Xvfb `:99`에서 실행. 기동 후 WebKitNetworkProcess·WebKitWebProcess까지 뜸. 앱 로그 (`logs/app-run-3rd.log`)는 libEGL DRI3 경고 2줄뿐, 앱 에러 없음.
- 스크린샷: `evidence/3rd/` 33개 파일 (본문 24장 + 확대 crop 9장).

### 5.1 루브릭 채점표 (16개 항목)

| 항목 | 판정 | 증거 (evidence/3rd) | 비고 |
|---|---|---|---|
| 1.1 앱 기동 첫 화면 * | **Pass** | `01-first-screen.png` 07:50:14 | 30초 안에 메인 창 표시, 크래시 다이얼로그 없음 |
| 1.2 창 크기·레이아웃 * | **Fail** | `01-first-screen.png`, `21-min-size.png` 07:59:48 | 기본 1440x920은 정상. 그러나 1024x700으로 줄이면 툴바 우측 버튼(도형·그림·개체 속성 이후)이 잘려서 접근 불가. 가로 스크롤도 없어 우회 불가 |
| 1.3 좌·우 패널 구성 * | **Pass** | `01-first-screen.png`, `17-panel-right.png` 07:58:43 | 기본 왼쪽 AI 패널 + 중앙 편집기. "AI 패널: 좌측" 토글로 오른쪽 이동 가능, 겹침 없음 |
| 1.4 메뉴·툴바·사이드바 | **Pass** | `01-first-screen.png` | 메뉴·툴바·사이드바 진입점 전부 보이고 글자·아이콘 깨짐 없음 (1440x920 기준) |
| 1.5 텍스트 가독성 * | **Fail** | `04-new-doc-typed.png`, `04-crop.png`, `08-retype2.png` | UI 텍스트는 정상. 그러나 편집기 페이지에 입력한 글자가 화면에 그려지지 않음 (아래 5.2 참조) |
| 1.6 테마·색상 | **Pass** | `01-first-screen.png` | 밝은 테마, 본문·배경 대비 양호, 버튼·선택 상태 구분됨. 단, 설정 화면에 테마 이름(Dune 등)이 명시돼 있지 않아 테마명은 미확인 |
| 1.7 에러 표시 | **Pass** | `05-save-dialog.png`, `16-ai-send-enter.png` | 저장 실패가 JS alert("저장 실패: 저장이 취소되었습니다")로 표시됨. AI 네트워크 오류도 인라인으로 표시됨. 조용히 실패하지 않음 |
| 2.1 새 문서 만들기 * | **Fail** | `02-new-doc.png` 07:50:52, `03-new-doc-after.png` 07:51:01 | 새 빈 문서는 열림 ("새 문서.hwp — 1페이지"). 그러나 제목·본문 입력이 화면에 보이지 않음 (5.2 참조) |
| 2.2 더미 HWPX 열기 * | **Fail** | `11-open-dialog.png` 07:53:21, `14-drop.png` | "열기" 클릭 시 파일 대화상자가 뜨지 않고 아무 반응 없음 (무음 실패). Xdnd 드래그앤드롭 시도에도 대상 창이 XdndStatus를 보내지 않음. CLI 인자 처리도 없음. 더미 파일 미개봉 |
| 2.3 문서 편집 | **Fail** | `04-new-doc-typed.png`, `08-retype2.png`, `10-select-all.png` | 입력한 글자가 화면에 반영되지 않음. Ctrl+A 선택 하이라이트도 없음 |
| 2.4 저장 | **Fail** | `05-save-dialog.png` 07:51:41 | 저장 클릭 시 네이티브 저장 대화상자가 뜨지 않고 JS alert "저장 실패: 저장이 취소되었습니다"만 표시됨. 파일 미생성 |
| 2.5 Agent CLI 패널 | **Pass** | `12-control-input.png`, `16-ai-send-enter.png` 07:58:32 | 입력창에 텍스트 입력됨. Enter로 전송 시 메시지 말풍선 + 오류 응답("LLM 네트워크 요청 실패", `https://api.baze.co/v1/gateway/chat/completions`)이 인라인 표시됨. 참고: 전송 버튼 클릭은 반응이 없고 Enter만 동작함. 라이브 AI 호출 성공은 아님 (키 미입력, 네트워크 도달 실패) |
| 2.6 문서 파싱 | **Not run** | — | 열 수 있는 문서가 없어 파싱 검증 불가 |
| 2.7 설정·키링 | **Fail** | `18-settings.png`, `19-key-typed.png`, `23-keyfield.png`, localstorage 덤프 | 설정 UI 존재, 더미 키 저장 동작함. 그러나 키가 **OS 키링이 아니라 WebKit localstorage에 평문(UTF-16LE)으로 저장됨** (`~/.local/share/com.hopclaw.desktop/localstorage/tauri_localhost_0.localstorage`, 키 `hop_key_baze`). 설정 화면의 "API 키는 로컬 PC에만 안전하게 저장되며 외부로 유출되지 않습니다" 문구와 모순됨. 원인: Rust `os-keyring` 피처가 optional이고 이 빌드에서 미활성화 (`secret_store.rs`의 StubSecretStore는 인메모리 폴백). 더미 키는 검증 후 설정에서 지워서 `hop_key_baze` 길이가 0임을 확인함 |
| 2.8 종료·재기동 | **Pass** (비고 있음) | `22-restart.png` 08:00:26 | 정상 종료 후 재기동됨. 홈 화면이 첫 기동과 바이트 동일 (`01`과 `22` SHA256 동일 `40d3e375…`). 최근 문서는 비어 있음 (저장된 적 없는 문서라 정상). 비고: AI 패널 위치 설정(우측)이 재기동 후 좌측으로 초기화됨 — 패널 위치가 지속되지 않음 |
| 2.9 크래시·로그 | **Pass** | `logs/app-run-3rd.log`, `logs/app-run-3rd-restart.log` | 검증 중 크래시 0건. 앱 로그는 libEGL DRI3 경고 2줄뿐 |

### 5.2 핵심 결함 1 — 편집기 입력 글자가 화면에 그려지지 않음 (1.5·2.1·2.3)

- 관찰 (3회 시도, 모두 동일): 새 문서에서 페이지 클릭 후 `Hello HOP-Claw test 123` 입력 → 화면에 글자 없음 (`04-new-doc-typed.png`). 확대 crop (`04-crop.png`)에도 글자 없고 캐럿만 보임. 재시도 `TEST123`도 동일 (`08-retype2.png`). Ctrl+A 후 선택 하이라이트도 없음 (`10-select-all.png`).
- 대조 테스트 (합성 입력 자체는 정상): AI 사이드바 메시지 입력창에 같은 방식으로 `hello control`을 치면 글자가 그대로 보임 (`12-control-input.png`). 즉 XTest 합성 키 입력은 웹뷰에 정상 전달됨. 문제는 캔버스 편집기 쪽에 국한됨.
- 모델에는 들어간 정황: 입력 직후 제목 표시줄이 `저장됨` → `수정됨 ●`으로 바뀌었고 (`03-titlebar.png` → `04-titlebar.png`), 캐럿 위치가 입력 글자 수만큼 이동한 것으로 보임. 단, 되돌리기 버튼 상태는 전·후 픽셀 동일하고, Ctrl+Z 후에도 `수정됨` 표시가 유지되며, 앱 데이터 디렉터리에서 입력 문자열을 찾지 못함. 모델 수신 여부는 확정할 수 없음.
- 가설 (미확정): (a) 캔버스 텍스트 렌더링이 Xvfb 무가속 환경(WebKitGTK, libEGL DRI3 경고)에서 그려지지 않음, (b) 합성 클릭으로 캔버스 에디터 포커스가 제대로 잡히지 않아 입력이 에디터에 도달하지 않음. 실제 PC(가속 환경)에서 재확인이 필요함. 어느 쪽이든 "화면에 보인다"는 루브릭 기준에는 Fail.

### 5.3 핵심 결함 2 — 파일 열기·저장 대화상자가 뜨지 않음 (2.2·2.4)

- "열기" 클릭: 아무 반응 없음 (대화상자·오류 모두 없음). "저장" 클릭: JS alert "저장 실패: 저장이 취소되었습니다"만 뜨고 대화상자는 안 뜸.
- Tauri dialog 플러그인(`@tauri-apps/plugin-dialog` 2.4.0, rfd 기반)이 Xvfb 환경에서 네이티브 대화상자를 열지 못한 것으로 보임. 열기는 무음 실패라 앱 결함 성격이 더 큼.
- 우회 시도: Xdnd 드래그앤드롭 — 대상 창은 `XdndAware` v5이나 XdndEnter/Position에 XdndStatus 응답 없음. CLI 인자 처리 없음 (`main.rs`는 `hop_claw_lib::run()`만 호출, `--help`도 별도 창을 띄울 뿐).

### 5.4 핵심 결함 3 — API 키 평문 localstorage 저장 (2.7)

- 더미 키 `baze_dummy_test_123`을 설정에 저장한 뒤 디스크를 전수 확인한 결과, 평문 파일(.env 등)에는 없었으나 WebKit localstorage SQLite(`tauri_localhost_0.localstorage`, `ItemTable`)에 `hop_key_baze` = `baze-dummy-test-123` (UTF-16LE 평문)으로 저장돼 있었고, 재기동 후에도 설정 화면에 마스킹된 채로 남아 있었음.
- OS 키링(Secret Service)은 이 환경에 없음 (dbus 세션 버스 없음, gnome-keyring 없음) — 그러나 그것과 별개로 프론트엔드가 키를 localstorage에 직접 저장하는 구조라, 키링이 있는 환경에서도 같은 경로로 평문 저장될 가능성이 있음. 코드상 Rust `secret_store.rs`는 `os-keyring` 피처 미활성화 시 인메모리 스텁을 씀.
- 참고: 입력한 밑줄(`_`)이 저장 시 대시(`-`)로 바뀜 (`baze-dummy-test-123`). 키 입력 경로의 별도 이상으로 기록함.
- 정리: 검증 종료 전 설정에서 더미 키를 지웠고, DB에서 `hop_key_baze` 길이가 0임을 확인함 (`24-key-cleared.png`).

### 5.5 기타 관찰

- 전송 버튼 클릭은 반응이 없고 Enter만 메시지를 보냄 (2.5 비고).
- 1024x700에서 "인라인 AI 도구" 플로팅 버튼이 툴바·페이지 경계에 걸쳐 뜸 (`21-min-size.png`).
- 재기동 후 홈 화면이 첫 기동과 바이트 동일 (결정적 렌더링).
- 앱은 `com.hopclaw.desktop` 이름으로 `~/.local/share/com.hopclaw.desktop/`에 WebKit 데이터를 씀.

## 6. 이전 실행 대비 (2차 → 3차)

| 항목 | 2차 (f8f8225) | 3차 (f8f8225, 동일 HEAD) |
|---|---|---|
| libzstd1 | hatch2 (다운그레이드 미승인) | stock으로 다운그레이드 완료 |
| dev 패키지 4개 | 미설치 | 설치 완료 |
| Tauri 빌드 | Fail (gdk-sys) | **Pass — deb/rpm/AppImage 산출** |
| 앱 기동 | Not run | **기동 성공, 홈 화면 표시** |
| 루브릭 | 전부 Not run | 16개 중 Pass 8, Fail 7, Not run 1 |

## 7. 전체 판정: Fail

- 필수(*) 항목 중 1.2·1.5·2.1·2.2가 Fail이므로 루브릭 기준 전체 Fail.
- 다만 2차의 Fail(빌드 불가)과 성격이 다름: 이제는 빌드·기동이 되고, 남은 문제는 (1) 캔버스 편집기 입력 미표시, (2) 파일 열기·저장 대화상자 미동작, (3) API 키 평문 저장, (4) 1024x700 툴바 잘림.
- 다음 단계 제안: (a) 실제 PC(가속 환경)에서 1.5·2.1·2.3 재확인 — Xvfb 환경 탓인지 앱 결함인지 가리기, (b) 파일 대화상자 미동작 원인 확인 (rfd/GTK 경로), (c) API 키 저장 경로를 OS 키링으로 변경 또는 최소한 localstorage 평문 저장 중단, (d) 1024x700 툴바 반응형 처리.

## 8. 증거 목록

- `evidence/3rd/` 스크린샷 33개 (SHA256은 `results.json` 참조)
- `logs/tauri-build-3rd.log` (빌드 성공, 경고 1건), `logs/apt-update-3rd.log`, `logs/libzstd1-downgrade.log`, `logs/apt-install-dev-packages-3rd.log`, `logs/app-run-3rd.log`, `logs/app-run-3rd-restart.log`, `logs/xvfb-3rd.log`
- 백업: `~/workspace/backups/libzstd1-2026-11-27/`
- 스크립트: `/tmp/xdo.py` (XTest 입력 합성), `/tmp/xdnd.py` (Xdnd 드롭 시도)
