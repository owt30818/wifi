# ens20 네트워크 확장 계획

> 작성일: 2026-07-09 (최종 갱신: 2026-07-10)
> 상태: **완료 — 실제 기기로 엔드투엔드 인증 테스트 성공**
> 목적: `ens20` 인터페이스에 IP를 추가하고, 해당 대역에서 오는 RADIUS 인증 요청을 FreeRADIUS가 받아들이도록 구성

---

## 1. 배경 / 목표

- 현재 서버는 이더넷 인터페이스 3개를 가짐 (`ens18`, `ens19`, `ens20`).
- `ens20`은 현재 **미사용 상태**(IP 없음, DOWN).
- 요구사항: `ens20`에 새 IP/서브넷을 할당하고, 그 대역에서 들어오는 AP들의 RADIUS 인증 요청을 처리하고 싶음.
- **핵심 전제**: 인증 대상 사용자(MAC 기반, `radcheck` 테이블)는 기존과 동일함. 즉 **어느 서브넷/AP를 통해 붙든 같은 사용자 목록으로 인증**해야 함 — 신규 사용자 등록이나 `radcheck` 데이터 복제는 필요 없음.

---

## 2. 현재 상태 조사 결과

### 2.1 네트워크 인터페이스 (`ip addr`, `ip route`)

| 인터페이스 | 상태 | MAC | IP / 대역 | 역할 |
|---|---|---|---|---|
| `ens18` (enp0s18) | UP | <MAC> | `<INTERNAL_IP>/<CIDR>` | 기본 게이트웨이(`<GATEWAY_IP>`) — 관리/외부망 |
| `ens19` (enp0s19) | UP | <MAC> | `<INTERNAL_IP>/<CIDR>` | WiFi/AP 대역 (YS-WIFI, `<SUBNET_1>`) |
| `ens20` (enp0s20) | **DOWN** | <MAC> | 없음 | 미사용, 확장 대상 |

<!-- 기술 메모: bc:24:11:* MAC 프리픽스는 Proxmox VE(QEMU) 가상 NIC이므로 이 서버는 VM. ens20의 실제 연결 여부는 하이퍼바이저(vmbr 브리지) 설정에 달려있음 — OS 레벨 설정만으로는 해결 불가. -->

### 2.2 `ens20` 물리/가상 링크 상태

**[해결됨]** 최초 조사 시(인터페이스 `DOWN` 상태) `ethtool`이 `Link detected: no`로 보고했으나, 이는 인터페이스가 관리적으로 내려가 있어 링크 협상 자체가 안 된 것이었음. 실제로는 다음과 같이 IP 부여 + `up` 후 정상 동작 확인됨:

```
$ sudo ip addr add <INTERNAL_IP>/<CIDR> dev ens20
$ sudo ip link set ens20 up
$ ip addr show ens20
4: ens20: <BROADCAST,MULTICAST,UP,LOWER_UP> ...
    inet <INTERNAL_IP>/<CIDR> scope global ens20

$ ping <GATEWAY_IP>
64 bytes from <GATEWAY_IP>: icmp_seq=1 ttl=64 time=1.03 ms
```

`LOWER_UP` 확인 + 게이트웨이(`<GATEWAY_IP>`) 핑 성공 → Proxmox 브리지 연결은 이미 되어 있던 상태였음 (별도 하이퍼바이저 작업 불필요했음).

<!-- 기술 메모: 위 설정은 `ip addr add`로 준 임시 설정이라 재부팅 시 사라짐. 영구 반영은 아래 3장의 netplan 단계에서 처리. -->

### 2.3 FreeRADIUS 클라이언트 설정 (`/etc/freeradius/3.0/clients.conf`)

```
client YS-WIFI {
        ipaddr = <SUBNET_1>
        secret = <RADIUS_SECRET>
}
```

**중요 발견**: AP를 개별 등록하는 방식이 아니라, **CIDR 대역 전체를 하나의 client 블록으로 신뢰**하는 방식. FreeRADIUS는 "가장 구체적으로 매칭되는(smallest network) client"를 자동 선택하므로, 새 대역도 동일한 패턴으로 블록 하나만 추가하면 됨.

<!-- 보안 메모: 위 secret 값이 이번 대화 중 채팅 로그에 평문으로 노출됨. 인증 흐름 자체에는 지금 영향 없으나, 여유 있을 때 secret 로테이션 권장 (clients.conf 수정 + AP/NAS 쪽 동시 반영 필요하므로 별도 작업으로 분리할 것). -->

<!-- 기술 메모: radcheck(사용자 인증 테이블)는 NAS IP/서브넷과 무관하게 전역으로 조회되므로, 새 client 블록을 추가하는 것만으로 기존 사용자 그대로 새 대역에서도 인증됨. 사용자 데이터 마이그레이션/복제 불필요. -->

### 2.4 기타 확인 못한 부분

- `/etc/netplan/*.yaml` — Permission denied (읽기 권한 없음, sudo 필요)
- `radiusd.conf`의 `listen {}` 섹션 — 특정 인터페이스 바인딩 여부 미확인 (일반적으로 FreeRADIUS는 기본 전체 인터페이스(0.0.0.0)에서 리슨하므로 대부분 별도 설정 불필요할 것으로 추정되나 **확정 아님**)
- `mods-enabled/sql`의 `read_clients` 설정 여부 (SQL `nas` 테이블 기반 동적 client 로딩 사용 중인지) — 미확인. 현재 clients.conf 방식이 이미 동작 중인 것으로 보아 정적 clients.conf가 최소한 활성 경로인 것은 확실함.

---

## 3. 제안 계획 (실행 순서, 아직 미확정 값 포함)

1. **하이퍼바이저 레벨**: `ens20`이 연결될 Proxmox 브리지(vmbr) 확인/연결 — 이 문서 범위 밖, 별도 처리
2. **netplan 설정 추가** (`/etc/netplan/50-cloud-init.yaml`) — **[완료]** IP `<INTERNAL_IP>/<CIDR>` 영구 반영, `netplan try` → "Configuration accepted" 확인
   ```yaml
   network:
     version: 2
     ethernets:
       ens18:
         addresses:
         - "<MGMT_IP>/<CIDR>"
         nameservers:
           addresses:
           - <DNS_IP>
           search: []
         routes:
         - to: "default"
           via: "<MGMT_GATEWAY_IP>"
       ens19:
         addresses:
         - "<WIFI_IP_1>/<CIDR>"
       ens20:
         addresses:
         - "<WIFI_IP_2>/<CIDR>"
   ```
   - 적용 전 임시 검증: `sudo ip addr add <INTERNAL_IP>/<CIDR> dev ens20 && sudo ip link set ens20 up` → 게이트웨이 핑 성공 확인됨 (2.2 참고)
   - 영구 반영은 `netplan apply` 대신 `sudo netplan try` 사용 (120초 내 미확인 시 자동 롤백, 원격 세션 단절 방지)
   - 적용 전 원본 백업: `/etc/netplan/50-cloud-init.yaml.bak`
3. **FreeRADIUS `clients.conf`에 새 대역용 블록 추가** — **[진행 중]** 신규 secret 발급 결정됨 (`openssl rand -base64 24`로 생성, 실제 값은 이 문서에 기록하지 않음 — git 추적 문서에 secret 중복 노출 방지, 명령 이력/`clients.conf` 자체에서 확인)
   ```
   client YS-WIFI-2 {
       ipaddr = <SUBNET_2>
       secret = <생성된 secret — clients.conf 참고>
   }
   ```
   - 적용 방법: 파일 끝에 append (FreeRADIUS는 위치 무관하게 최적 CIDR 매칭이라 append가 안전)
   - 적용 전 백업: `/etc/freeradius/3.0/clients.conf.bak`
   - **[완료]** `sudo freeradius -CX` 검증 통과 → `sudo systemctl restart freeradius` 실행 → `active (running)`, `Processing requests` 확인됨 (2026-07-10 10:17 KST)
4. **방화벽(UFW)**: `ens20`에서 UDP 1812(Access)/1813(Accounting) 허용

<!-- 기술 메모(중요): <SUBNET_2>는 RFC1918 사설망 대역(10.0.0.0/8, 172.16.0.0/12, 192.168.0.0/16)이 아니라 비RFC1918 공인 할당 대역의 일부임. 완전히 폐쇄망이고 인터넷으로 라우팅되지 않는다면 내부적으로 문제 없이 동작하지만, 다음을 확인/주의할 것:
     1) ens18(기본 게이트웨이 경유 인터넷 업링크)로 이 대역 트래픽이 절대 나가지 않도록 라우팅 격리 필요 — 만약 실제 <SUBNET_2> 소유 기관과 통신 시도가 생기면 충돌/드롭 가능
     2) NAT/방화벽 정책에서 이 대역이 사설망으로 오인되어 아웃바운드 마스커레이딩 규칙에 안 걸리는지 확인
     3) 정책적으로 문제 없다면 그대로 진행 가능 — 학교 등 폐쇄망에서 공인대역을 사설처럼 쓰는 사례 자체는 드물지 않음 -->

5. **(선택) Portal `access_points` 테이블에 신규 AP 등록** — 인증 자체엔 불필요하지만, 대시보드/Online Users 페이지에서 AP 이름으로 표시하려면 필요 (v1.0.3에서 NAS IP 기반 추적으로 전환됨, `SYSTEM_STATUS.md` 참고)
6. **FreeRADIUS 재시작** (`sudo systemctl restart freeradius`)
7. **실제 AP 1대로 인증 테스트** 후 확대 적용

<!-- 기술 메모: 6번 재시작은 서비스 중단을 유발하므로(FreeRADIUS는 현재 181개 활성 세션 처리 중), 운영 시간 외 또는 저사용 시간대에 진행 권장. reload(`systemctl reload freeradius` 또는 HUP 시그널)로 대체 가능한지 사전 확인 가치 있음. -->

---

## 4. 확정/미확정 사항

- [x] **새 서브넷 대역**: `<SUBNET_2>` (넷마스크 `<NETMASK>`)로 확정
  - 네트워크 주소: `<SUBNET_2_NETWORK>`
  - 브로드캐스트: `<SUBNET_2_BROADCAST>`
  - 사용 가능 호스트: `<SUBNET_2_FIRST_HOST>` ~ `<SUBNET_2_LAST_HOST>` (4,094개)
  - 기존 `ens18(<MGMT_SUBNET>)`, `ens19(<SUBNET_1>)`와 대역 겹침 없음 확인됨
  - ⚠️ 비RFC1918 공인 IP 대역 사용에 따른 라우팅 격리 주의사항은 위 3장 기술 메모 참고
- [x] **RADIUS secret 정책**: 신규 발급으로 확정 (`openssl rand -base64 24`) — 대역별 secret 분리로 보안 경계 확보
- [x] **ens20 물리/가상 연결**: 확인 완료 — 브리지 이미 연결되어 있었음, 임시 IP 부여 후 게이트웨이 핑 성공 (2.2 참고)
- [x] **radiusd.conf listen 설정 확인**: `freeradius -CX` 결과 `listen { ipaddr = * }`로 전체 인터페이스 리슨 중 — `ens20` 추가 설정 불필요
- [x] **clients.conf 문법 검증**: `sudo freeradius -CX` → `client YS-WIFI-2` 정상 로드, `Configuration appears to be OK`
  <!-- 참고: read_clients=yes + client_query로 SQL `nas` 테이블 기반 동적 client 로딩도 병행 활성화되어 있음을 확인. 지금 정적 clients.conf 방식과 공존하며 충돌 없음. -->

---

## 4.5 실제 인증 테스트 결과 (2026-07-10)

**테스트 기기**: `<MAC>` (별칭: "<NAME> test", `managed_devices`에 기존 등록됨 — `status: allowed`, SSID 제한 없음, DB 추가 작업 불필요)

`sudo systemctl restart freeradius` 직후 게이트웨이를 통해 접속 시도 → **엔드투엔드 성공**:

| 확인 항목 | 결과 |
|---|---|
| `radpostauth.reply` | `Access-Accept` (10:17:39) |
| `radacct.nasipaddress` | `<INTERNAL_IP>` — 새 대역(`<SUBNET_2>`) 내, `YS-WIFI-2` client 정상 매칭 |
| `radacct.calledstationid` | `<MAC>:YS-HS-TEST` (AP BSSID:SSID) |
| `radacct.framedipaddress` | `<INTERNAL_IP>` — 게이트웨이 DHCP 정상 동작 확인 |
| `radacct.acctstoptime` | `NULL` (세션 유지 중) |

netplan(ens20 IP) → FreeRADIUS `clients.conf`(`YS-WIFI-2`) → 게이트웨이 DHCP → 실제 인증까지 전 구간 검증 완료.

<!-- 기술 메모: 재시작 직후 radius.log에 다음 경고가 찍힘 (YS-WIFI, YS-WIFI-2 양쪽 모두):
     "It looks like the client has been updated to protect from the BlastRADIUS attack.
      Please set require_message_authenticator = true for client <이름>"
     이는 인증을 막지 않는 정보성 권고임 (실제로 Access-Accept 발급됨, 위 표 참고). BlastRADIUS는 2024년 공개된 RADIUS/UDP 프로토콜 취약점으로,
     최신 클라이언트(AP)가 이미 Message-Authenticator를 보내고 있다는 신호. clients.conf의 해당 client 블록에
     `require_message_authenticator = yes`를 추가하면 이 취약점을 완전히 차단할 수 있음 — 별도 후속 작업으로 권장 (인증 자체엔 영향 없는 보안 강화 항목). -->

---

## 5. UniFi Controller 연동 정보

| 항목 | 값 |
|---|---|
| RADIUS 서버 IP | `<INTERNAL_IP>` (`ens20`) |
| Authentication Port | `1812` |
| Accounting Port | `1813` |
| Shared Secret | `clients.conf`의 `YS-WIFI-2` 블록 참고 (문서에 값 미기재) |

설정 경로: `Settings → Profiles → RADIUS` → 프로필 생성 → WLAN Security에서 해당 프로필 연결 (MAC-based Authentication)

### 5.1 추가로 확인 필요한 선행 조건 (미해결)

- [x] **AP용 DHCP 스코프 담당 확인**: UniFi는 자체 DHCP가 아니라 **3rd party 게이트웨이**에서 DHCP를 관리 중. `<GATEWAY_IP>`(2.2 핑 테스트에서 응답한 주소)이 그 게이트웨이로 추정됨 — 이미 이 대역에 존재/라우팅 중인 것으로 보임. **이 리눅스 서버(FreeRADIUS/Portal) 쪽에서는 DHCP 구성 불필요** — 책임 범위 밖.
  <!-- 기술 메모: DHCP 스코프(<SUBNET_2>용 풀, 임대시간 등)가 게이트웨이에 실제로 활성화되어 있는지는 게이트웨이 관리자가 별도 확인해야 함. 이 문서 범위 밖이라 여기서는 "누가 담당인지"만 확정. -->
- [ ] **MAC 주소 포맷 일치**: `radcheck.username`은 `AA-BB-CC-DD-EE-FF`(대문자, 대시 구분) 형식 기대 (`CLAUDE.md` 명시). UniFi RADIUS 프로필의 MAC 포맷 설정을 이에 맞춰야 인증 성공.

---

## 5.5 후속 권장 작업 (선택, 인증 자체엔 영향 없음)

- [ ] `clients.conf`의 `YS-WIFI`, `YS-WIFI-2` 블록에 `require_message_authenticator = yes` 추가 — BlastRADIUS 공격 방어 강화 (4.5 기술 메모 참고)
- [ ] 기존 `YS-WIFI` secret(`<RADIUS_SECRET>`) 로테이션 — 이번 작업 중 대화 로그에 평문 노출됨
- [x] ~~방화벽(UFW) UDP 1812/1813 확인~~ — 실제 인증 테스트가 즉시 성공한 것으로 보아 해당 트래픽이 차단되지 않음을 실증적으로 확인. 명시적 UFW 규칙 존재 여부까지 확인하고 싶다면 별도로 `sudo ufw status`로 점검 가능(선택 사항)

---

## 6. 참고 문서

- `SYSTEM_STATUS.md` — 현재 시스템 전체 상태, NAS IP 기반 AP 추적 전환 내역
- `OPERATIONS_GUIDE.md` — 서비스 재시작/모니터링 절차
- `CLAUDE.md` — 프로젝트 아키텍처 전반
