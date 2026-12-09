# WiFi Admin Portal - 운영 가이드

**대상:** 시스템 관리자
**작성일:** 2026-03-30

---

## 📋 목차

1. [일상 운영](#일상-운영)
2. [모니터링](#모니터링)
3. [백업](#백업)
4. [문제 해결](#문제-해결)
5. [성능 최적화](#성능-최적화)
6. [보안 관리](#보안-관리)

---

## 일상 운영

### 시스템 상태 확인 (매일)

```bash
# 모든 서비스 상태 한 번에 확인
systemctl status mariadb freeradius wifi-admin-portal --no-pager

# 활성 세션 수 확인
mysql -u radius -p radius -e "SELECT COUNT(*) as active FROM radacct WHERE acctstoptime IS NULL;"

# 디스크 사용량 확인
df -h

# 로그 파일 크기 확인
du -sh /var/log/freeradius/
```

### 로그 확인 (주간)

```bash
# FreeRADIUS 오류 확인
grep -i error /var/log/freeradius/radius.log | tail -20

# Portal 로그 확인
tail -50 /home/owt30818/wifi-admin-portal/backend/server.out

# Deadlock 오류 빈도 확인
grep -i deadlock /var/log/freeradius/radius.log | wc -l
```

---

## 모니터링

### 실시간 활성 세션 모니터링

```bash
# 실시간 세션 수
MYSQL_PWD='<DB_PASSWORD>' watch -n 5 'mysql -u radius radius -se "SELECT COUNT(*) FROM radacct WHERE acctstoptime IS NULL;"'

# AP별 접속자 수
mysql -u radius -p radius -e "
SELECT
  a.name as AP명,
  COUNT(*) as 접속자수
FROM radacct r
JOIN access_points a ON r.nasipaddress = a.nas_ip_address
WHERE r.acctstoptime IS NULL
GROUP BY a.name
ORDER BY 접속자수 DESC;
"
```

### 특정 사용자 모니터링

```bash
# MAC 주소로 접속 기록 조회
MAC="AA-BB-CC-DD-EE-FF"
mysql -u radius -p radius -e "
SELECT
  DATE_FORMAT(acctstarttime, '%Y-%m-%d %H:%i:%s') as 시작,
  DATE_FORMAT(acctstoptime, '%Y-%m-%d %H:%i:%s') as 종료,
  acctsessiontime as 세션시간초,
  framedipaddress as IP주소,
  nasipaddress as AP_IP
FROM radacct
WHERE username = '$MAC'
ORDER BY acctstarttime DESC
LIMIT 10;
"
```

### 시스템 리소스 모니터링

```bash
# CPU 및 메모리 사용량
top -b -n 1 | grep -E "node|freeradius|mysql"

# MySQL 연결 수
mysql -u radius -p -e "SHOW PROCESSLIST;" | wc -l

# Portal API 응답 확인
curl -s http://localhost:3000/api/health
```

---

## 백업

### 데이터베이스 백업 (매일 권장)

```bash
# 전체 radius 데이터베이스 백업
BACKUP_DATE=$(date +%Y%m%d_%H%M%S)
mysqldump -u radius -p radius > /backup/radius_$BACKUP_DATE.sql

# 압축 백업
mysqldump -u radius -p radius | gzip > /backup/radius_$BACKUP_DATE.sql.gz

# 특정 테이블만 백업
mysqldump -u radius -p radius radacct radcheck managed_devices > /backup/radius_partial_$BACKUP_DATE.sql
```

### 자동 백업 스크립트 (cron)

```bash
# 백업 스크립트 생성
cat > /home/owt30818/backup_radius.sh << 'EOF'
#!/bin/bash
BACKUP_DIR="/backup/radius"
DATE=$(date +%Y%m%d_%H%M%S)
KEEP_DAYS=30

# 백업 디렉토리 생성
mkdir -p $BACKUP_DIR

# 데이터베이스 백업
MYSQL_PWD="<DB_PASSWORD>" mysqldump -u radius radius | gzip > $BACKUP_DIR/radius_$DATE.sql.gz

# 오래된 백업 삭제 (30일 이상)
find $BACKUP_DIR -name "radius_*.sql.gz" -mtime +$KEEP_DAYS -delete

echo "Backup completed: radius_$DATE.sql.gz"
EOF

chmod +x /home/owt30818/backup_radius.sh

# crontab 등록 (매일 새벽 2시)
crontab -e
# 추가: 0 2 * * * /home/owt30818/backup_radius.sh >> /var/log/radius_backup.log 2>&1
```

### 설정 파일 백업

```bash
# FreeRADIUS 설정 백업
sudo tar -czf /backup/freeradius_config_$(date +%Y%m%d).tar.gz /etc/freeradius/3.0/

# Portal 설정 백업
tar -czf /backup/portal_config_$(date +%Y%m%d).tar.gz /home/owt30818/wifi-admin-portal/backend/.env

# systemd 서비스 파일 백업
sudo cp /etc/systemd/system/wifi-admin-portal.service /backup/
```

### 복구 방법

```bash
# 데이터베이스 복구
mysql -u radius -p radius < /backup/radius_YYYYMMDD_HHMMSS.sql

# 압축 백업 복구
gunzip < /backup/radius_YYYYMMDD_HHMMSS.sql.gz | MYSQL_PWD='<DB_PASSWORD>' mysql -u radius radius
```

---

## 문제 해결

### WiFi Portal이 응답하지 않을 때

```bash
# 1. 서비스 상태 확인
systemctl status wifi-admin-portal

# 2. 로그 확인
journalctl -u wifi-admin-portal -n 100 --no-pager

# 3. 프로세스 확인
ps aux | grep "node.*server.js"

# 4. 포트 사용 확인
netstat -tlnp | grep :3000
# 또는
ss -tlnp | grep :3000

# 5. 재시작
sudo systemctl restart wifi-admin-portal

# 6. 즉시 확인
curl http://localhost:3000/api/health
```

### FreeRADIUS 인증 실패

```bash
# 1. FreeRADIUS 상태 확인
systemctl status freeradius

# 2. 사용자 등록 확인 (MAC 주소로)
mysql -u radius -p radius -e "SELECT * FROM radcheck WHERE username = 'AA-BB-CC-DD-EE-FF';"

# 3. 최근 인증 실패 로그
grep -i "reject\|fail" /var/log/freeradius/radius.log | tail -20

# 4. 디버그 모드로 실행
sudo systemctl stop freeradius
sudo freeradius -X
# 테스트 후 Ctrl+C
sudo systemctl start freeradius

# 5. MySQL 연결 확인
mysql -u radius -p -e "SELECT 1;"
```

### RADIUS 세션 기록(accounting) 누락

인증(Access-Request)은 되는데 `radacct` 에 세션 기록이 안 보이는 장애입니다. 원인은 두 가지였습니다.
1. **accounting secret 불일치**: Accounting-Request 가 FreeRADIUS 에서 버려져 행 자체가 안 생김.
2. **AP 시계 오차(NTP 미동기화)**: 행은 계속 생기지만, FreeRADIUS 가 AP 가 보낸 Event-Timestamp 로
   `acctstarttime`·`acctupdatetime`·`acctstoptime` 을 채우기 때문에 몇 달 전 날짜로 저장됨.
   시간 조건 조회(최근 N시간)에서 빠져 "기록 없음"처럼 보이고, 예전 `cleanup_db.js`(`acctstarttime` 7일 기준)가 갓 들어온 행을 지웠음.

접속은 정상이라 사용자는 모르고, 포털의 접속자 현황·AP별 접속자·트러블슈팅의 RADIUS 세션만 비거나 이상하게 보입니다.

**증상**
- 대시보드에 "RADIUS 프로필 … 인증 secret과 accounting secret이 다릅니다" 또는 "세션 기록 누락 의심 AP N대" 경고
  (UniFi 상 ONLINE 이고 최근 6시간 접속자가 있는데 `radacct` 에 그 AP 의 NAS IP·BSSID 기록이 없음)
  - "최근 6시간" 은 AP 시각이 아니라 삽입 순서(`radacctid`)로 봅니다: 시각이 6시간 안인 첫 행의 `radacctid` 이후에 들어온 행은
    날짜가 틀려도 기록으로 칩니다. 그래서 시계만 틀린 AP 는 "누락"이 아니라 아래 "AP 시계 오차"로 나옵니다.
  - `radacct` 기록 = 최근 6시간 안에 들어왔거나 종료된 세션, 또는 아직 열려 있고 그 기기가 UniFi 상 지금도 같은 AP 에 접속 중인 세션.
    이 서버는 interim update 가 꺼져 있어 며칠째 붙어 있는 기기는 시작 기록뿐이므로, 같은 AP 에 접속 중이면 기간과 상관없이 기록으로 칩니다.
    이미 떠나거나 다른 AP 로 이동한 기기의 열린 세션(Acct-Stop 유실, 몇 달 된 것도 있음)은 치지 않습니다.
  - 그래서 accounting 이 막 끊긴 직후에는, 그 전부터 붙어 있던 기기가 떠나거나 다른 AP 로 이동할 때까지 그 AP 경고가 늦게 뜰 수 있습니다.
  - 컨트롤러 갱신에 실패했거나 UniFi 접속 기기 목록을 읽지 못할 때는 해당 컨트롤러의 AP 를 누락 판정에서 제외하며, 어느 컨트롤러가 제외되었는지 대시보드에 표시됩니다.
  - 지금 accounting 기록(`radacct`)이 있는 SSID 에 접속 중인 기기가 있는 AP 만 판정 대상이며, 비-RADIUS SSID 나 RADIUS MAC 인증만 켜고 accounting 이 없는 SSID(`pop`) 기기는 무시됩니다.
- 대시보드에 "AP 시계 오차 N대: <AP> (<일>일)" 경고: 최근 6시간 안에 들어온 그 NAS 의 행 중 가장 새 시각이
  서버 시각보다 1일 이상 과거 (일수 = 대략적인 AP 시계 오차). 시각이 맞는 행이 1건이라도 들어오면 최대 5분 내 사라짐
- 트러블슈팅 결과에 "최근 6시간 접속자가 있었지만 RADIUS 세션 기록(accounting)이 없습니다"
- 접속자 현황에 특정 컨트롤러의 AP 가 아예 나오지 않음

**확인**
```bash
# 1. FreeRADIUS 가 accounting 패킷을 버리는지 (client 이름·IP 대역으로 어느 컨트롤러인지 확인)
sudo grep "invalid Request Authenticator" /var/log/freeradius/radius.log | tail -5
sudo grep -c "invalid Request Authenticator" /var/log/freeradius/radius.log

# 2. AP(NAS IP)별 마지막으로 들어온 행(radacctid 최대)과 그 시각. 시각 조건으로 거르지 말 것 (AP 시계가 틀리면 빠짐)
#    last_id 가 다른 AP 들과 비슷하게 크면 기록은 들어오는 중. 그런데 last_time 이 며칠 이상 과거면 AP 시계 오차
mysql -u radius -p radius -e "
SELECT r.nasipaddress, r.radacctid AS last_id, COALESCE(r.acctstoptime, r.acctupdatetime, r.acctstarttime) AS last_time
FROM radacct r JOIN (SELECT nasipaddress, MAX(radacctid) AS id FROM radacct GROUP BY nasipaddress) m ON m.id = r.radacctid
ORDER BY last_id;"

# 3. 같은 기간 해당 AP 의 인증은 정상인지 (Access-Accept 가 계속 쌓이면 accounting 만의 문제)
mysql -u radius -p radius -e "SELECT reply, COUNT(*), MAX(authdate) FROM radpostauth WHERE authdate > NOW() - INTERVAL 1 HOUR GROUP BY reply;"

# 4. 패킷이 실제로 오가는지 (AP IP 로 좁혀서). Accounting-Request/Response 가 보이면 secret 은 맞고 기록도 되는 중
sudo tcpdump -ni any udp port 1813 and host <AP IP> -c 20 -vv | grep -E "Accounting-(Request|Response)|Event-Timestamp"
```

포털은 UniFi classic API(`/proxy/network/api/s/<site>/rest/radiusprofile`, 읽기 전용)로 프로필의
인증 서버와 같은 IP 의 accounting 서버 secret 이 다른지만 비교하며, secret 값은 저장·응답·로그에 남기지 않습니다.

**해결 (secret 불일치)**
- UDM: Settings > Profiles > RADIUS > `wifiradius` 에서 Accounting 서버의 Shared Secret 을
  Authentication 서버 secret 과 같게 저장 (FreeRADIUS `clients.conf` 의 해당 client secret 과 같아야 함)
- 저장 후 몇 분 안에 `radacct` 에 해당 AP 의 새 행이 생기고, 로그의 `invalid Request Authenticator` 가 멈추는지 확인
- FreeRADIUS·포털 재시작은 필요 없습니다. 프로필 경고는 최대 1분 뒤 사라집니다. 누락 AP 경고는 해당 AP 에서 새 accounting 이 1건 이상 들어온 뒤 최대 5분(캐시 주기) 내 사라지며, 최근 6시간 내 접속자가 있었지만 설정 수정 뒤 accounting 이 아직 오지 않은 AP 는 최대 6시간까지 계속 표시됩니다.

**해결 (AP 시계 오차)**
- UniFi 컨트롤러의 NTP 서버를 이 서버(RADIUS 서버)의 내부 chrony 로 지정. AP 는 컨트롤러 설정을 따라 NTP 를 맞춥니다.
- 이 서버 chrony 는 `/etc/chrony` 의 `allow` 로 AP 대역만 허용: `192.168.100.0/22`(UDM AP), `11.166.192.0/20`(UniFi OS Server AP), `10.161.48.0/23`.
  `local stratum 10` 이라 외부 NTP 가 끊겨도 응답합니다. 새 AP 대역이 생기면 `allow` 추가 후 `sudo systemctl restart chrony`.
- 맞춰진 AP 는 다음 세션부터 오늘 날짜로 기록되고, 대시보드 시계 오차 경고는 최대 5분 내 사라집니다. 이미 저장된 과거 날짜 행은 고치지 않습니다.
- `cleanup_db.js` 는 `acctstarttime < 7일 전` 이면서 `radacctid` 가 "시각이 7일 안인 첫 행"보다 작은 행만 지웁니다.
  시계 틀린 AP 의 행도 들어온 지 7일이 지나야 지워지며, 시각이 7일 안인 행이 하나도 없으면 아무것도 지우지 않습니다.

**장애 기록**

| 날짜 | 내용 |
|------|------|
| 2026-12-02 13:11 ~ 12-08 | **1차 원인:** UDM `wifiradius` 프로필(SSID YS-Auth-WIFI-2025)의 accounting secret 이 인증 secret 과 달라 UDM AP 전체의 Accounting-Request 가 하루 3~5만 건 버려짐 (`invalid Request Authenticator`). 2026-12-08 발견, 같은 날 secret 수정 |
| 2026-12-08 ~ 12-09 | **2차, 실제로는 시계 오차:** secret 수정 뒤에도 UDM AP 대부분과 U6 LR-01(UniFi OS Server)이 "기록 없음"으로 보였으나, tcpdump 로 Accounting-Request/Response 정상 확인. AP 시계가 2026-08~10월로 43~124일 늦어 행이 과거 날짜로 저장된 것 (예: 192.168.100.33 radacctid 3566416 은 12-09 삽입, `acctstarttime` 2026-09-20). 시간 조건 조회에서 빠졌고, 12-09 03:00 `cleanup_db.js` 가 갓 들어온 행 3,802건을 삭제. 이전에 LR-01 "2026-08-29 부터 기록 없음·패킷 없음"으로 적었던 것도 같은 시계 오차였음 |
| 2026-12-09 11:3x | 컨트롤러 NTP 를 내부 chrony 로 변경. LR_15(192.168.100.35)부터 오늘 날짜로 기록 시작. `cleanup_db.js` 를 삽입 순서(`radacctid`) 기준 보존으로, 누락 판정을 삽입 순서 기준으로 변경하고 AP 시계 오차 경고 추가 |

### 데이터베이스 연결 오류

```bash
# 1. MariaDB 상태 확인
systemctl status mariadb

# 2. MySQL 프로세스 확인
ps aux | grep mysql

# 3. 오류 로그 확인
sudo tail -50 /var/log/mysql/error.log

# 4. 연결 수 확인
mysql -u radius -p -e "SHOW PROCESSLIST;"

# 5. 최대 연결 수 확인
mysql -u radius -p -e "SHOW VARIABLES LIKE 'max_connections';"

# 6. 재시작
sudo systemctl restart mariadb
```

### Deadlock 오류 빈발

```bash
# 1. 현재 Deadlock 빈도 확인
grep "Deadlock" /var/log/freeradius/radius.log | tail -20

# 2. MySQL 설정 조정
sudo nano /etc/mysql/mariadb.conf.d/50-server.cnf

# 추가/수정:
# [mysqld]
# innodb_lock_wait_timeout = 120
# max_connections = 300
# innodb_buffer_pool_size = 256M

# 3. MariaDB 재시작
sudo systemctl restart mariadb

# 4. FreeRADIUS 재시작
sudo systemctl restart freeradius
```

### 디스크 공간 부족

```bash
# 1. 디스크 사용량 확인
df -h

# 2. 큰 파일 찾기
du -sh /var/log/freeradius/*
du -sh /var/log/freeradius/radacct/*

# 3. 오래된 로그 정리
sudo find /var/log/freeradius/radacct -name "detail-*" -mtime +90 -delete

# 4. radwtmp 로그 정리 (오래된 것만)
sudo find /var/log/freeradius -name "radwtmp.*.gz" -mtime +90 -delete

# 5. 오래된 radacct 레코드 삭제 (1년 이상)
mysql -u radius -p radius -e "DELETE FROM radacct WHERE acctstarttime < DATE_SUB(NOW(), INTERVAL 1 YEAR);"
```

---

## 성능 최적화

### MySQL 최적화

```bash
# 1. 인덱스 확인
mysql -u radius -p radius -e "SHOW INDEX FROM radacct;"

# 2. 슬로우 쿼리 확인
mysql -u radius -p -e "SHOW VARIABLES LIKE 'slow_query_log%';"

# 3. 테이블 최적화 (주간)
mysql -u radius -p radius -e "OPTIMIZE TABLE radacct;"
mysql -u radius -p radius -e "OPTIMIZE TABLE radpostauth;"

# 4. 통계 정보 업데이트
mysql -u radius -p radius -e "ANALYZE TABLE radacct;"
```

### FreeRADIUS 최적화

```bash
# 1. 연결 풀 설정 확인
grep -A 10 "pool {" /etc/freeradius/3.0/mods-enabled/sql

# 2. 불필요한 로깅 비활성화
sudo nano /etc/freeradius/3.0/radiusd.conf
# auth = no
# auth_badpass = no
# auth_goodpass = no

# 3. 재시작
sudo systemctl restart freeradius
```

### Portal 백엔드 최적화

```bash
# 1. 프로세스 메모리 사용량 확인
ps aux | grep "node.*server.js" | awk '{print $6}'

# 2. 캐시 통계 확인 (Dashboard)
curl -s http://localhost:3000/api/dashboard | jq '.cache_hit_rate'

# 3. Rate limit 조정 (backend/server.js)
nano /home/owt30818/wifi-admin-portal/backend/server.js
# windowMs, max 값 조정

# 4. 재시작
sudo systemctl restart wifi-admin-portal
```

---

## 보안 관리

### 정기 보안 점검 (월간)

```bash
# 1. 실패한 로그인 시도 확인
mysql -u radius -p radius -e "
SELECT username, COUNT(*) as 시도횟수
FROM radpostauth
WHERE reply = 'Access-Reject'
  AND authdate >= DATE_SUB(NOW(), INTERVAL 7 DAY)
GROUP BY username
ORDER BY 시도횟수 DESC
LIMIT 20;
"

# 2. 비정상적인 접속 패턴 확인
mysql -u radius -p radius -e "
SELECT username, COUNT(*) as 접속횟수, COUNT(DISTINCT nasipaddress) as AP수
FROM radacct
WHERE acctstarttime >= DATE_SUB(NOW(), INTERVAL 1 DAY)
GROUP BY username
HAVING 접속횟수 > 50 OR AP수 > 5
ORDER BY 접속횟수 DESC;
"

# 3. 패키지 업데이트
sudo apt update
sudo apt list --upgradable | grep -E "freeradius|mariadb|nodejs"
```

### 비밀번호 관리

```bash
# 관리자 비밀번호 재설정
cd /home/owt30818/wifi-admin-portal/backend
node reset_admin_password.js

# MySQL radius 사용자 비밀번호 변경
mysql -u root -p
> ALTER USER 'radius'@'localhost' IDENTIFIED BY '새비밀번호';
> FLUSH PRIVILEGES;

# .env 파일 업데이트
nano /home/owt30818/wifi-admin-portal/backend/.env
# DB_PASSWORD=새비밀번호

# 서비스 재시작
sudo systemctl restart wifi-admin-portal
sudo systemctl restart freeradius
```

### 방화벽 설정 확인

```bash
# UFW 상태 확인
sudo ufw status

# 필수 포트 확인
# 3306 - MySQL (localhost만)
# 1812 - RADIUS Auth
# 1813 - RADIUS Accounting
# 3000 - Portal API (내부망만)
```

---

## 유지보수 체크리스트

### 매일
- [ ] 서비스 상태 확인 (`systemctl status`)
- [ ] 활성 세션 수 확인
- [ ] 디스크 사용량 확인

### 주간
- [ ] 로그 오류 확인
- [ ] Deadlock 빈도 확인
- [ ] 백업 정상 수행 확인
- [ ] 데이터베이스 백업 테스트

### 월간
- [ ] 오래된 로그 정리
- [ ] 데이터베이스 최적화
- [ ] 보안 점검
- [ ] 시스템 업데이트 확인
- [ ] 백업 복구 테스트

### 분기
- [ ] 전체 시스템 백업
- [ ] 재해 복구 시뮬레이션
- [ ] 성능 벤치마크
- [ ] 설정 문서 업데이트

---

## 긴급 연락처

**시스템 관리자:** owt30818
**프로젝트 위치:** `/home/owt30818/wifi-admin-portal`
**문서:** `CLAUDE.md`, `SYSTEM_STATUS.md`

---

## 빠른 참조

```bash
# 모든 서비스 재시작
sudo systemctl restart mariadb freeradius wifi-admin-portal

# 서비스 로그 실시간 확인
journalctl -u wifi-admin-portal -f

# 활성 세션 수
mysql -u radius -p radius -e "SELECT COUNT(*) FROM radacct WHERE acctstoptime IS NULL;"

# API 상태 확인
curl http://localhost:3000/api/health

# 디스크 사용량
df -h

# 프로세스 확인
ps aux | grep -E "node|freeradius|mysql" | grep -v grep
```
