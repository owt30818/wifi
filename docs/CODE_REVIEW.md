# 코드 리뷰 결과 (심층 분석)

> 작성일: 2026-06-05
> 대상: 현재 작업 중(uncommitted) 변경분 — "기기 다중 선택 → Allowed SSID 일괄 변경"
> 방법: `backend/routes/devices.js` 전체, `db.js`, `middleware/auth.js`, `Devices.jsx` 모달 정독 후 단건/일괄 로직 교차 검증
> 범위: 코드 변경 없음 (리뷰·현황 파악만)

---

## 📋 현황 요약

| 파일 | 변경 내용 | 빌드/문법 |
|------|----------|----------|
| `backend/routes/devices.js` | `PUT /bulk/ssids` 엔드포인트 추가 | ✅ 문법 OK |
| `frontend/src/pages/Devices.jsx` | 일괄 SSID 변경 모달/버튼 추가 | ✅ 빌드 성공 |
| `frontend/vite.config.js` | `server.host: true` (외부 IP 접속 허용) | ✅ OK |
| `*.out`, `README.md`, `task.md` | 로그/문서 | — |

**프로덕션 빌드 성공, 백엔드 문법 정상.** 실행 차단 오류 없음. `task.md` 상 기능은 아직 `[/]` 진행 중(통합/테스트 미완).

---

## 🔴 심층 분석으로 새로 발견한 핵심 문제

### A. 🔴 [보안] 일괄 엔드포인트에 sub_admin 권한범위(scope) 검증 누락 — **신규 코드 포함**

`PUT /bulk/ssids`는 미들웨어로 `verifyToken, isAdmin`만 사용합니다.
`isAdmin`은 `sub_admin`도 통과시킵니다 (`auth.js:20-27`).

그런데 **단건** 엔드포인트는 sub_admin의 관리 범위를 반드시 검사합니다:
- `PUT /:id` → `checkAccess(req.user, currentDevice)` (`devices.js:419`)
- `DELETE /:id` → `checkAccess(...)` (`devices.js:600`)

반면 **모든 일괄(bulk) 엔드포인트** — `bulk/status`, `bulk/group`, `bulk/ssids`(신규), `DELETE /bulk` — 은 `checkAccess`를 **호출하지 않습니다.**

➡️ **결과:** sub_admin이 API에 임의의 `ids` 배열을 보내면, **자신의 allowed_groups / allowed_ssids 범위 밖의 기기까지** SSID·그룹·차단상태를 변경하거나 삭제할 수 있습니다. 프론트엔드는 범위 내 기기만 보여주지만, API를 직접 호출하면 권한 경계가 뚫립니다.

신규 `/bulk/ssids`가 이 패턴을 그대로 답습했습니다. **권한 상승(scope bypass) 취약점**으로, 우선 처리 권장.

---

### B. 🔴 [기존 버그] `POST /bulk` (대량 등록)에서 정의되지 않은 변수 `mac` 참조

`devices.js:666` (대량 등록 핸들러 내부):

```js
const regex = `(:${list.join('|:')})$`;
await db.execute(
    'INSERT INTO radcheck (...) VALUES (?, ?, ?, ?)',
    [mac, 'Called-Station-Id', '=~', regex]   // ← 'mac' 은 이 스코프에 없음. 'normalizedMac' 이어야 함
);
```

이 핸들러에는 `mac` 변수가 없습니다(`mac_address`, `normalizedMac`만 존재). 따라서 **SSID가 지정된 기기를 대량 등록하면** `ReferenceError`가 발생합니다.

➡️ **결과:** 그 시점에 이미 `managed_devices` INSERT(648행)와 기본 password INSERT(655행)는 성공한 뒤이므로, 해당 기기는 **SSID 제한 없이(모든 SSID 허용)** 등록됩니다. 그런데 catch에서 `failed++`로 집계되어 사용자에게는 "Database error / 실패"로 보고됩니다. → **데이터는 잘못 들어가고, 결과 보고도 틀린** 이중 결함.

이번 변경분은 아니지만, SSID 일괄 기능과 같은 영역이라 함께 처리 권장.

---

## 🟡 신규 코드 자체에 대한 리뷰 (정정 포함)

### 1. 🟡 트랜잭션 부재 — 단, **코드베이스 전반의 기존 패턴**
`/bulk/ssids`는 `managed_devices` UPDATE 후 기기별 `radcheck` DELETE→INSERT를 트랜잭션 없이 수행합니다. 중간 실패 시 부분 적용 → 기기 접속 정보 유실 위험.
- **정정:** 이는 신규 코드만의 문제가 아니라 **단건 `PUT /:id`, `bulk/status`, `:id/status` 등 모든 핸들러가 동일하게 트랜잭션 미사용**입니다. 즉 신규 코드는 기존 관례를 따른 것이라 "회귀(regression)"는 아니지만, 위험 자체는 실재합니다. 개선한다면 일괄 핸들러 전체에 일관되게 적용 권장.

### 2. 🟢 SSID 정규식 — 단건/일괄 **완전 일치 확인됨** (1차 우려 해소)
4곳(`POST /`, `PUT /:id`, `bulk/status`, `bulk/ssids`) 모두 동일:
```js
const regex = `(:${list.join('|:')})$`;   // op: '=~', attr: 'Called-Station-Id'
```
➡️ 단건과 일괄 결과가 달라질 우려는 **없음**. (1차 리뷰의 #3 우려 철회)
- 남은 잠재 이슈(전 구간 공통): SSID 이름에 정규식 특수문자가 들어가면 이스케이프되지 않음. 현재 SSID 네이밍상 문제 없을 가능성이 높고, 일관적이므로 우선순위 낮음.

### 3. 🟢 커넥션 풀 — **고갈 에러는 발생하지 않음** (1차 우려 정정)
`db.js`: `connectionLimit: 30`(워커당), `waitForConnections: true`, `queueLimit: 0`(무제한 큐).
`Promise.all`로 N개 기기를 동시 실행해도 초과분은 **에러 없이 큐에 대기**합니다.
➡️ "풀 고갈로 실패"는 과장이었음. 다만 수백 대 동시 선택 시 **순간 부하·지연**은 가능 → 대량 처리 시 순차/배치 분할은 여전히 고려 가치 있음.

### 4. 🟢 `status` 기반 분기 정확
`/bulk/ssids`는 기기의 현재 `status`를 읽어, `blocked`면 `Auth-Type := Reject`만 쓰고 SSID 규칙을 건너뜁니다. 차단 기기의 SSID를 바꿔도 차단 유지 → 올바름.

### 5. 🟢 `created_at` 처리 차이 (경미)
단건 `PUT /:id`는 수정 시 `created_at = CURRENT_TIMESTAMP`로 **갱신**(가입일을 수정일처럼 사용 — 그 자체가 다소 이상함). `/bulk/ssids`는 `created_at`을 건드리지 않음.
➡️ 동작 불일치이나, 일괄 쪽이 오히려 더 합리적. 정보 차원에서만 기록.

### 6. 🟢 프론트엔드 모달 — 이상 없음
- 체크박스 전체 해제 시 `bulkAllowedSsids=''` → 백엔드에서 `null` 저장(제한 없음). 안내문과 일치.
- `''.split(',')` → `['']` → trim 후 `includes(ssid)` false로 정상 처리.
- `ssidOptions`는 컴포넌트 상태에서 채워져 정상 참조됨.

---

## ⚠️ 기존 코드의 Lint 이슈 (이번 변경과 무관)
`npm run lint`: **24 errors / 4 warnings** — 대부분 기존 누적 문제, 빌드/실행 비차단.
- `'err' is defined but never used` (catch 다수)
- `Cannot create components during render` (`SortIcon`을 render 내부 선언)
- `Calling setState synchronously within an effect` (여러 페이지 `useEffect`)

---

## ✅ 결론 및 우선순위

빌드/실행은 정상이며, 가장 중요한 것은 **새로 발견한 보안 문제(A)** 와 **기존 데이터 정합성 버그(B)** 입니다.

| 순위 | 항목 | 심각도 | 신규/기존 |
|------|------|--------|-----------|
| 1 | **A. bulk 엔드포인트 sub_admin scope 검증 누락** | 🔴 보안 | 신규 포함(전 bulk 공통) |
| 2 | **B. `POST /bulk` 의 `mac` 미정의 → SSID 대량등록 오작동** | 🔴 버그 | 기존 |
| 3 | 1. 트랜잭션 부재 (데이터 정합성) | 🟡 | 코드베이스 공통 |
| 4 | 3. 대량 동시 실행 부하/지연 | 🟢 | 신규 |
| 5 | 기존 lint 정리 | 🟢 | 기존 |

> 1차 리뷰 대비 정정: SSID 정규식 불일치 우려(해소), 풀 고갈 에러(→ 큐 대기로 정정). 대신 더 중대한 A·B 발견.
