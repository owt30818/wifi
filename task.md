# Task Checklist

- [x] Fix CSV Export on /devices to download all records <!-- id: 0 -->
    - [x] Update Backend API to support `all=true` <!-- id: 1 -->
    - [x] Update Frontend `handleExport` to fetch all data <!-- id: 2 -->

# 개발자 모드 구동 및 설정

- [x] 개발 환경 명령어 확인 및 분석
- [x] 프로젝트 환경 구성 확인
    - [x] 백엔드 `NODE_ENV` 처리 확인
    - [x] 프론트엔드 API 엔드포인트 설정 확인
- [x] 개발 서버 실행
    - [x] 백엔드 서버 실행 (nodemon)
    - [x] 프론트엔드 서버 실행 (vite)
- [x] 구동 상태 점검

# 기기 다중 선택 처리: Allowed SSIDs 일괄 변경

- [/] 기존 구조 파악
    - [ ] 프론트엔드 `Devices.jsx` 다중 선택 액션 처리 방식 확인
    - [ ] 백엔드 `devices.js` 기존 다중 처리 API 검토
- [ ] 백엔드 API 구현
    - [ ] DB `managed_devices` 의 `allowed_ssids` 컬럼 일괄 업데이트 로직 추가
- [ ] 프론트엔드 UI 수정
    - [ ] 다중 선택 액션 바에 "SSID 변경" 모달 추가
    - [ ] 수정된 SSID를 백엔드 API로 전송하는 액션 로직 구현
- [ ] 기능 통합 및 테스트
