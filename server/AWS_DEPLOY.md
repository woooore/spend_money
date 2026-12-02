# 말콕(Malkok) AWS EC2 백엔드 배포 가이드

이미 사용 중인 AWS EC2 서버에 **추가 서버비 0원**으로 말콕 로그인·아이디/비번 찾기·가족 연동·데이터 동기화 API를 올리는 가이드입니다.
`server/aws-server.js`는 **외부 npm 패키지 없이 Node.js 18+ 내장 모듈만 사용**하므로 설치 과정이 매우 간단합니다.

---

## 1. EC2 서버에 코드 받기
```bash
git clone https://github.com/woooore/spend_money.git ~/malkok
cd ~/malkok/server
```
*(이미 클론되어 있다면 `cd ~/malkok && git pull`)*

---

## 2. 백그라운드 실행 (systemd 또는 pm2)

### 방법 A: `pm2` 사용 시 (가장 간단)
```bash
PORT=3400 DATA_DIR=/home/ubuntu/malkok-data pm2 start aws-server.js --name malkok-api
pm2 save
```

### 방법 B: `nohup`으로 빠르게 테스트
```bash
PORT=3400 DATA_DIR=~/malkok-data nohup node aws-server.js > malkok.log 2>&1 &
curl http://localhost:3400/health
```
`{"ok":true,"service":"malkok-aws-api","users":0}` 이 나오면 정상 실행입니다!

---

## 3. 외부 접속 열기 (둘 중 택 1)

### A. HTTPS 도메인이 이미 있는 경우 (권장 · Nginx 리버스 프록시)
기존 Nginx 설정의 `server { ... }` 안에 아래 블록만 추가하세요:
```nginx
location /malkok-api/ {
    proxy_pass http://127.0.0.1:3400/malkok-api/;
    proxy_set_header Host $host;
    proxy_set_header X-Real-IP $remote_addr;
}
```
적용 후 `sudo systemctl reload nginx` → 최종 서버 주소: **`https://내도메인/malkok-api`**

### B. IP로 바로 테스트할 경우
* AWS 콘솔 → **EC2 → 보안 그룹(Security Group) → 인바운드 규칙 편집** → 사용자 지정 TCP 포트 **`3400`** 허용
* 최종 서버 주소: **`http://<EC2-공인IP>:3400`**
*(안드로이드 앱에서 `http://` 통신 시 필요하면 `capacitor.config.json`에 `cleartext: true`를 켜면 됩니다.)*

---

## 4. 말콕 앱에 서버 주소 연결
`www/app.js` 6번째 줄의 `DEFAULT_SERVER_URL`에 위 주소를 넣고 APK를 다시 빌드하면,
**사용자 화면에서 '서버 주소 설정' 칸이 완전히 사라지고 바로 로그인·회원가입·가족 연동이 동작합니다!**

```js
const DEFAULT_SERVER_URL = 'https://내도메인/malkok-api';
```

---

## 5. 향후 사용자 증가 시 확장 방법
* 현재 DB는 `/home/ubuntu/malkok-data/malkok-db.json`에 원자적 저장(atomic rename)되어 수천 명 규모까지 가볍게 동작합니다.
* 사용자가 수만 명 이상으로 늘어나면 같은 EC2(또는 AWS RDS PostgreSQL)로 DB 저장부만 교체하면 앱 수정 없이 그대로 확장할 수 있습니다.
