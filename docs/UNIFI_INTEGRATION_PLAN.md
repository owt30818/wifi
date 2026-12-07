# UniFi 컨트롤러 연동 계획

> 상태: 계획 (구현 전) · 작성 2026-12-07
> 근거: UniFi Network API 10.1.84 공식 OpenAPI 명세, developer.ui.com 공식 문서, 운영 DB 조회 결과(읽기 전용).
> opus와 agy가 각각 조사한 내용을 합쳤습니다.

## 1. 배경

### 운영 환경
- **컨트롤러 두 대**가 AP를 나눠 관리합니다. 하나는 **UDM Pro**이고, 다른 하나는 **UniFi OS Server**입니다.
- 두 컨트롤러의 AP 모두 **이 포털이 사용하는 FreeRADIUS 서버 하나**로 인증합니다. 그래서 `radacct`에는 두 컨트롤러의 AP가 섞여서 기록됩니다.
- AP는 모두 UniFi 장비이고, 포털 `access_points` 테이블에 27대가 등록되어 있습니다(U6-LR 계열).

### 지금 문제: "Unknown AP"
지금 포털은 `radacct.nasipaddress`를 `access_points.nas_ip_address`와 맞춰서 AP 이름을 찾습니다. 그런데 2026-12-07에 운영 DB를 조회해 보니, 접속 중인 AP 4대 중 3대가 "Unknown AP"로 나왔습니다. 원인은 **이름이 등록되지 않아서가 아니라 AP의 IP가 바뀌었기 때문**이었습니다.

| 접속 기록의 NAS IP | 접속 기록의 BSSID(`calledstationid` 앞부분) | 포털에 등록된 AP |
|---|---|---|
| `11.166.192.51` | `D0-21-F9-6A-B5-17` | **U6-LR_01_2** (등록 IP `192.168.100.21`, MAC 일치) → IP가 달라 연결되지 않음 |
| `11.166.193.36` | `D0-21-F9-6A-C1-BF` | `Unknown AP (C1-BF)`의 MAC이 `D2-21-F9-1A-C1-BF`로 잘못 등록됨 |
| `11.166.205.201` | `D0-21-F9-6A-C4-A7` | U6-LR_03_2 (IP 일치, 정상) |
| `192.168.100.45` | `0C-EA-14-52-ED-44` | `Unknown AP-ED-44`의 MAC이 `0E-EA-14-12-ED-44`로 잘못 등록됨 |

**결론:** IP 하나만으로 AP를 찾는 방식은 AP의 IP가 바뀌면 깨집니다. UniFi API는 AP의 **현재 IP·MAC·이름**을 알려 주므로 이 문제를 근본적으로 해결합니다. 이번 연동의 가장 큰 이유입니다.

## 2. 사용할 API와 UniFi API 정책

| 구분 | API | 사용 여부 |
|---|---|---|
| 공식 · 로컬 | **UniFi Network Integration API** `https://{consoleIP}/proxy/network/integration/v1/...` | **사용 (1순위)** |
| 공식 · 클라우드 | 같은 API를 클라우드 커넥터로 호출: `https://api.ui.com/v1/connector/consoles/{consoleId}/proxy/network/integration/v1/...` | 로컬 접속이 안 되는 컨트롤러에만 사용 |
| 공식 · 클라우드 | Site Manager API `https://api.ui.com/v1/...` | 사용 안 함. 이름·모델·상태·펌웨어 정도만 제공해서 Integration API로 충분합니다. |
| 비공식 | 옛 컨트롤러 API `/api/s/<site>/stat/...` | **사용 안 함** |

**Integration API를 쓰는 이유**
- Ubiquiti가 버전을 관리하는 공식 API입니다. OpenAPI 명세가 공개되어 있습니다(서버 주소는 위 두 가지).
- 인증은 `X-API-Key` 헤더 하나로 끝납니다. 관리자 ID와 비밀번호를 포털에 저장하지 않아도 됩니다.
- UDM Pro와 UniFi OS Server **모두 UniFi OS 기반**이라, 두 컨트롤러에 **같은 코드**로 붙을 수 있습니다.

**비공식 옛 API를 쓰지 않는 이유**
- 공식 문서에 없어서 지원 대상이 아닙니다.
- 쿠키와 CSRF 토큰으로 로그인해야 하고, 그러려면 관리자 계정이 필요합니다.
- 컨트롤러 버전이 올라가면 예고 없이 깨질 수 있습니다.

**API 키 정책** (developer.ui.com Getting Started 기준)
- 키는 그 키를 만든 UI 계정에 묶입니다. **그 계정을 삭제하면 키도 즉시 무효가 됩니다.**
- 그래서 키는 **연동 전용 계정**으로 만들어야 합니다. 개인 관리자 계정으로 만들면 그 사람이 퇴사할 때 연동이 끊깁니다.
- 키는 컨트롤러마다 따로 만듭니다. UDM Pro용 키 1개, UniFi OS Server용 키 1개입니다.

**호출 제한**
- 공식 문서에서 로컬 Integration API의 호출 제한 수치는 확인하지 못했습니다.
- 클라우드 커넥터는 콘솔당 분당 100회입니다(조사 보고 기준).
- 이 계획은 컨트롤러당 1분에 몇 번만 호출하므로 어느 쪽이든 문제가 되지 않습니다.

## 3. 가져올 데이터 (공식 명세 10.1.84 기준)

| 엔드포인트 | 쓰는 필드 | 용도 |
|---|---|---|
| `GET /v1/sites` | `id`, 이름 | 컨트롤러별 사이트 ID 확인 |
| `GET /v1/sites/{siteId}/devices` | `id`, `name`, `model`, `macAddress`, `ipAddress`, `state`, `firmwareVersion`, `firmwareUpdatable`, `features` | AP 목록. 이름·모델·현재 IP·온라인 여부·펌웨어 |
| `GET /v1/sites/{siteId}/devices/{id}` | `interfaces.radios[]`(채널, 채널 폭, 주파수, 규격), `uplink` | AP 상세 (2단계) |
| `GET /v1/sites/{siteId}/devices/{id}/statistics/latest` | `uptimeSec`, `lastHeartbeatAt`, `cpuUtilizationPct`, `memoryUtilizationPct`, `uplink.rx/txRateBps` | AP 상태 지표 (2단계) |
| `GET /v1/sites/{siteId}/clients` | `macAddress`, `ipAddress`, `connectedAt`, `uplinkDeviceId` | 기기가 어느 AP에 붙어 있는지 (3단계) |

**주의할 점**
- **목록 조회는 한 번에 최대 200개, 기본값은 25개입니다.** AP가 27대라 `limit`을 지정하지 않으면 일부가 빠집니다. `limit=200`을 쓰고, `totalCount`를 보고 다음 페이지를 이어서 조회합니다.
- **공식 API로는 얻을 수 없는 정보:** 기기별 SSID, 신호 세기(RSSI), 채널 사용률, 만족도 점수. AP별·SSID별 접속 수는 지금처럼 `radacct`로 셉니다.
- AP 재시작, 장비 등록(adopt), 삭제 같은 변경 API(POST/DELETE)는 **쓰지 않습니다**. 조회(GET)만 합니다.

### AP를 찾는 순서 (포털 데이터와 연결)
1. **UniFi 장비의 IP = `radacct.nasipaddress`** — UniFi가 현재 IP를 알려 주므로 IP가 바뀌어도 맞습니다.
2. **UniFi 장비 MAC과 `access_points.mac_address`** — 실측해 보니 포털에 등록된 MAC은 **AP 본체 MAC이 아니라 BSSID**(U6 LR 기준 본체 MAC + 2)였습니다. 본체 MAC으로는 22대 중 0대, 본체 MAC + 2로는 20대가 맞았습니다. 그래서 MAC은 IP로 못 찾을 때만 보조로 쓰고, 본체 MAC과 본체 MAC + 2를 모두 비교합니다. 형식은 `AA-BB-CC-DD-EE-FF`로 바꿔서 비교합니다.
3. 둘 다 안 맞으면 지금처럼 `access_points`의 수동 등록 이름, 그것도 없으면 `Unknown AP (<ip>)`.

`calledstationid` 앞부분(BSSID)도 본체 MAC과 다릅니다. 그래서 보조 수단으로만 씁니다.

**컨트롤러 두 대의 결과는 합쳐서 하나의 AP 목록으로 씁니다.** 같은 IP나 MAC이 양쪽에 나오는 일은 없어야 하지만, 혹시 나오면 로그를 남기고 먼저 찾은 쪽을 씁니다.

### UDM Pro 실측 결과 (2026-12-07, 조회만 함)
- **접속:** `https://192.168.100.1`, Network 애플리케이션 **11.1.61**, 사이트 1개(`Default`). API 키로 `/v1/info`, `/v1/sites`, `/v1/sites/{id}/devices`를 조회해서 성공했습니다.
- **장비:** 23대이고, 그중 AP는 U6 LR 22대입니다. 20대가 온라인이고, **U6-LR_17, U6-LR_19 두 대는 오프라인**입니다. U6-LR_17은 펌웨어도 6.7.31로 다른 AP(6.7.57)보다 낮습니다.
- **IP로 찾기:** 포털 `access_points`와 IP로 맞춰 보니 22대 중 21대가 맞았습니다. 그중 2대는 포털에 "Unknown AP"로 등록되어 있었는데, UniFi 이름으로 바로 확인됩니다.
  - `Unknown AP (32)` → U6-LR_12
  - `Unknown AP-ED-44` → U6-LR_25-4-2
- **이름 차이:** UniFi 이름과 포털 이름이 조금 다른 AP가 6대 있습니다. 예: UniFi `U6-LR_23-4-1`, 포털 `U6-LR_23`. 2026-12-07에 포털 이름을 UniFi 이름으로 통일했고, 이후로는 UniFi 이름을 우선합니다.
- **UDM Pro에 없는 AP:** 지금 접속이 있는 `11.166.x` 주소의 AP 3대는 UDM Pro 목록에 없습니다. 지금 접속 32건 중 28건이 이 3대에 몰려 있습니다. **UniFi OS Server 쪽 AP로 보이며, OS Server 키를 넣은 뒤 확인해야 합니다.**
- **인증서:** 자체 서명이고 이름은 `unifi.local`이며, 접속 IP(`192.168.100.1`)는 인증서에 들어 있지 않습니다. 그래서 인증서를 `*_CA_CERT`로 고정하고, TLS 이름을 인증서 이름(`unifi.local`)으로 지정해서 검증합니다(Node `https.Agent`의 `servername`). 검증을 끄지 않습니다.
- **명세 버전:** 실제 Network 버전(11.1.61)이 이 계획이 근거로 삼은 명세(10.1.84)보다 새것입니다. 쓰는 필드는 모두 실제 응답에 있었습니다.

## 4. 구조

```
backend/services/unifi.js   (새 파일 하나)
  ├─ 컨트롤러 목록을 .env에서 읽음
  ├─ 각 컨트롤러: GET /v1/sites → GET /v1/sites/{id}/devices (페이지 단위)
  ├─ 결과를 합쳐서 IP 기준, MAC 기준 조회표를 만듦
  └─ 60초 동안 메모리에 보관 (컨트롤러별 따로)

routes/access_points.js, routes/dashboard.js
  └─ AP 이름을 찾을 때: UniFi 조회표 → access_points → "Unknown AP"
```

**설정** (`backend/.env`, git에 올리지 않음. 형식은 `backend/.env.example` 참고)
```
# UDM Pro
UNIFI_UDM_URL=https://<UDM Pro IP>
UNIFI_UDM_API_KEY=...
UNIFI_UDM_CA_CERT=/etc/wifi-portal/udm-pro.pem
UNIFI_UDM_SITE=

# UniFi OS Server
UNIFI_OS_SERVER_URL=https://<UniFi OS Server 주소>
UNIFI_OS_SERVER_API_KEY=...
UNIFI_OS_SERVER_CA_CERT=/etc/wifi-portal/unifi-os-server.pem
UNIFI_OS_SERVER_SITE=

UNIFI_TIMEOUT_MS=5000
UNIFI_CACHE_SEC=60
```
- 컨트롤러가 두 대로 정해져 있으므로, JSON 하나에 몰아넣지 않고 컨트롤러마다 따로 칸을 둡니다. 손으로 채우기 쉽게 하려는 것입니다.
- `*_URL`이나 `*_API_KEY`가 비어 있으면 그 컨트롤러 연동은 꺼지고, 지금 동작이 그대로 유지됩니다.
- `*_URL`에는 `https://`를 포함해서 쓰고, 끝에 `/`를 붙이지 않습니다. 코드에서 `/proxy/network/integration/v1/...`을 붙입니다. 클라우드 경유일 때는 `https://api.ui.com/v1/connector/consoles/<consoleId>`를 씁니다.
- `*_SITE`가 비어 있으면 `/v1/sites`로 찾은 모든 사이트를 조회합니다.

**캐시와 클러스터**
- 서버 프로세스(워커)마다 60초 동안 메모리에 보관합니다.
- 워커가 2개, 컨트롤러가 2대이므로 1분에 많아야 8번 정도 호출합니다(사이트 조회 + 장비 조회).
- DB 테이블과 별도 스케줄러는 1단계에 만들지 않습니다. 워커가 늘거나 기록이 필요해지면 그때 DB 저장으로 바꿉니다.

**컨트롤러에 연결되지 않을 때**
- 요청마다 5초 제한을 둡니다.
- 실패하면 마지막으로 성공한 결과를 계속 쓰고, 화면에 "UniFi 연결 불가 (마지막 갱신 hh:mm)"를 표시합니다.
- 결과가 아예 없으면 지금처럼 `radacct`와 `access_points`만으로 동작합니다.
- 한 컨트롤러가 실패해도 다른 컨트롤러의 결과는 그대로 씁니다.
- 응답이 429(호출 제한)이면 `Retry-After`를 지킵니다.

**보안**
- API 키는 백엔드에만 두고, 화면(API 응답)에는 절대 내보내지 않습니다. UniFi 정보는 관리자 라우트(`isAdmin`)에서만 제공합니다.
- 컨트롤러의 자체 서명 인증서 때문에 검증을 끄는 것(`NODE_TLS_REJECT_UNAUTHORIZED=0`, `rejectUnauthorized:false`)은 **금지**합니다. 컨트롤러 인증서(PEM)를 `caCert`로 지정해서, 그 인증서로만 검증합니다.
- 키는 연동 전용 계정으로 만들고, 가능하면 보기 전용 권한으로 만듭니다. 로컬 API 키를 읽기 전용으로 제한할 수 있는지는 공식 문서에서 확인하지 못했습니다. 실제 컨트롤러에서 확인이 필요합니다.

## 5. 단계별 계획

### 1단계: AP 목록 연동 (최소)
- `services/unifi.js`를 만들고, `/v1/sites`와 `/devices`만 조회합니다.
- **AP 관리 화면:** UniFi 이름, 모델, 현재 IP, 상태(온라인/오프라인), 펌웨어 버전과 업데이트 가능 여부를 보여 줍니다. 어느 컨트롤러의 AP인지도 표시합니다.
- **대시보드:** AP 이름을 UniFi 기준으로 표시해서 "Unknown AP"를 없애고, 오프라인 AP 수를 핵심 수치 줄에 추가합니다.
- **이름 우선순위:** UniFi 이름을 먼저 씁니다. UniFi에서 이름을 바꾸면 포털에도 바로 반영됩니다. 포털 이름은 UniFi가 모르는 AP이거나, 컨트롤러에 한 번도 연결되지 않았을 때만 씁니다. 처음에는 포털 이름을 먼저 썼는데, 운영자가 UniFi 이름으로 통일하기로 해서 2026-12-07에 바꿨습니다. DB 스키마는 바꾸지 않습니다.

### 2단계: AP 상태 지표
- 가동 시간, 마지막 응답 시각, CPU·메모리 사용률, 라디오별 채널·채널 폭·규격을 보여 줍니다. AP 상세를 열 때만 조회합니다.
- 오프라인 AP가 있으면 경고를 표시합니다.

### 3단계: 접속 기기 교차 확인
- `/clients`의 `uplinkDeviceId`로 UniFi가 센 AP별 무선 접속 수를 구해서, `radacct` 세션 수와 나란히 보여 줍니다. 접속 종료(Acct-Stop) 기록이 빠진 경우를 찾는 데 씁니다.
- UniFi에는 보이는데 `managed_devices`에 없는 MAC을 찾아 표시합니다.

### 연동 후 점검 (기존 0단계)
1~3단계를 마친 뒤 다시 점검합니다. UniFi가 AP의 현재 IP와 MAC을 알려 주면 아래 두 문제는 대부분 저절로 해결될 것으로 봅니다. 연동 결과를 보고 남는 것만 처리합니다.
- **BSSID 보조 매칭이 필요한가:** IP로 못 찾으면 `calledstationid`의 BSSID로 `access_points.mac_address`를 한 번 더 찾는 방식입니다. UniFi 연결이 끊겼을 때를 대비해 필요한지 판단합니다.
- **잘못 등록된 MAC 2개를 고칠 것인가:** `D2-21-F9-1A-C1-BF`(Unknown AP (C1-BF))와 `0E-EA-14-12-ED-44`(Unknown AP-ED-44)입니다. UniFi 목록과 비교해서 실제 AP MAC으로 고치거나, 중복된 행을 지웁니다. 운영 데이터를 바꾸는 작업이라 운영자가 확인한 뒤에 진행합니다.

## 6. 시작 전에 준비할 것 (운영자)

| # | 할 일 | 확인 방법 |
|---|---|---|
| 1 | 두 컨트롤러의 UniFi OS 버전과 Network 애플리케이션 버전 확인 | 콘솔 설정 화면 (Integration API가 메뉴에 있으면 지원) |
| 2 | 연동 전용 계정 생성 | 가능하면 보기 전용 권한 |
| 3 | 각 컨트롤러에서 API 키 발급 | Network 애플리케이션의 Integrations 메뉴. 정확한 메뉴 위치는 버전마다 다를 수 있음 |
| 4 | 포털 서버에서 각 컨트롤러 443 포트로 접속되는지 확인 | `curl -sk -H "X-API-Key: <키>" https://<컨트롤러>/proxy/network/integration/v1/info` |
| 5 | 각 컨트롤러의 인증서(PEM) 저장 | `openssl s_client -connect <컨트롤러>:443 -showcerts` |
| 6 | AP 주소가 `11.166.x`로 옮겨 간 것이 의도한 변경인지 확인 | 네트워크 설계 확인. IP가 자주 바뀌면 1단계의 효과가 더 큼 |

4번에서 로컬 접속이 안 되는 컨트롤러가 있으면, 그 컨트롤러만 클라우드 커넥터 주소로 설정합니다. 이때 `consoleId`가 필요하고, 키는 unifi.ui.com에서 발급합니다.

## 7. 위험 요소

| 위험 | 대응 |
|---|---|
| Integration API 버전이 올라가며 필드가 바뀜 | 쓰는 필드를 최소로 하고, 없는 필드는 빈 값으로 처리. 명세 버전을 이 문서에 기록 |
| 키를 만든 계정이 삭제되어 키가 무효가 됨 | 연동 전용 계정 사용. 연결 실패가 화면에 보이게 함 |
| UniFi OS Server와 UDM Pro의 API 버전이 서로 다름 | 컨트롤러별로 `/v1/info`의 버전을 기록하고 로그에 남김 |
| 컨트롤러 장애나 네트워크 단절 | 마지막 결과를 계속 쓰고, RADIUS 기반 화면은 그대로 동작 |
| 자체 서명 인증서 | 인증서를 지정해서 검증. 검증을 끄지 않음 |

## 8. 하지 않는 것
- **비공식 옛 컨트롤러 API:** 공식 지원이 없고, 버전이 바뀌면 깨질 수 있습니다.
- **변경 기능:** AP 재시작, 장비 등록, 삭제 같은 쓰기 기능은 넣지 않습니다.
- **공식 API에 없는 지표:** SSID별 신호 세기나 채널 사용률은 다루지 않습니다.
- **Site Manager API 별도 연동:** Integration API로 충분합니다.

## 참고
- UniFi Network API 10.1.84 OpenAPI 명세: https://developer.ui.com/network/v10.1.84/openapi.json
- Network API Getting Started (API 키, `X-API-Key` 헤더, 키 수명 정책): https://developer.ui.com/network/v10.1.84/gettingstarted
- Site Manager API Getting Started: https://developer.ui.com/site-manager/v1.0.0/gettingstarted
- Getting Started with the Official UniFi API: https://help.ui.com/hc/en-us/articles/30076656117655-Getting-Started-with-the-Official-UniFi-API
