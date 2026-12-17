package com.seutengim8.mysocial.hook;

import android.app.Activity;
import android.os.Bundle;
import android.view.Gravity;
import android.widget.TextView;

public class InfoActivity extends Activity {
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        TextView tv = new TextView(this);
        tv.setText("MySocial 번역 훅 (LSPosed)\n\n"
                + "1. LSPosed에서 'MySocial 번역 훅' 모듈을 켭니다.\n"
                + "2. 적용 범위에 카카오톡·라인·디스코드 등을 선택합니다.\n"
                + "3. MySocial 앱의 전체 번역이 켜져 있어야 동작합니다.\n\n"
                + "다른 앱(은행 앱 등)으로 전환하면 훅이 자동으로 일시정지되고 원문을 복원합니다.\n"
                + "번역은 MySocial 앱의 온디바이스 번역을 그대로 사용하며 서버로 전송하지 않습니다.\n\n"
                + "이 모듈은 선택 사항이며 인터넷 권한·광고·수집 기능이 없습니다.\n"
                + "은행·결제 앱은 적용 범위와 호출 허용 목록에서 제외되며, 루팅 감지 우회는 하지 않습니다.\n"
                + "비밀번호 입력창과 버튼은 번역 대상에서 제외됩니다.");
        tv.setTextSize(15);
        tv.setPadding(48, 64, 48, 48);
        tv.setGravity(Gravity.START);
        setContentView(tv);
    }
}
