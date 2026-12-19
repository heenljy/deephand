package com.dsh.android;

import android.app.Activity;
import android.app.Dialog;
import android.content.*;
import android.content.res.ColorStateList;
import android.graphics.drawable.GradientDrawable;
import android.net.Uri;
import android.text.format.DateUtils;
import android.view.*;
import android.widget.*;

/** Full-screen preferences. All release validation and installation stays in SelfUpdater. */
final class UpdatePage extends Dialog {
    private final SharedPreferences prefs;
    private final int ink, bg, quiet, fill;
    private final TextView check, stamp;
    private int dp(int n) { return Math.round(getContext().getResources().getDisplayMetrics().density*n); }
    private TextView text(String s,int size,int color,boolean bold) {
        TextView t=new TextView(getContext());
        t.setText(s); t.setTextSize(size); t.setTextColor(color);
        t.setGravity(Gravity.CENTER); t.setIncludeFontPadding(false);
        if (bold) t.setTypeface(android.graphics.Typeface.DEFAULT_BOLD);
        return t;
    }
    private void pill(View t,int color,int radius) {
        GradientDrawable g=new GradientDrawable(); g.setColor(color); g.setCornerRadius(dp(radius));
        t.setBackground(new android.graphics.drawable.RippleDrawable(ColorStateList.valueOf(0x33888888),g,null));
    }
    private void addRow(LinearLayout box,LinearLayout row) {
        row.setMinimumHeight(dp(76));
        row.setPadding(0,dp(14),0,dp(14));
        box.addView(row,-1,-2);
    }
    private LinearLayout column(String title,String sub){
        LinearLayout col=new LinearLayout(getContext());col.setOrientation(LinearLayout.VERTICAL);
        col.setGravity(Gravity.START);col.setPadding(0,0,dp(12),0);
        TextView label=text(title,15,ink,false), hint=text(sub,13,quiet,false);
        label.setGravity(Gravity.START);hint.setGravity(Gravity.START);
        hint.setPadding(0,dp(5),0,0);col.addView(label,-1,-2);col.addView(hint,-1,-2);
        return col;
    }
    UpdatePage(final Activity host, boolean dark, final SharedPreferences prefs, final Runnable runCheck) {
        super(host,dark?android.R.style.Theme_Material_NoActionBar:android.R.style.Theme_Material_Light_NoActionBar);
        this.prefs=prefs;
        ink=dark?0xfff5f5f5:0xff131313;bg=dark?0xff111111:0xffffffff;
        quiet=dark?0xffaaaaaa:0xff686868;fill=dark?0xff222222:0xfff5f5f5;
        Window window=getWindow();
        window.setStatusBarColor(bg);window.setNavigationBarColor(bg);
        window.getDecorView().setSystemUiVisibility(dark?0:View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR|View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR);
        ScrollView scroller=new ScrollView(host);scroller.setBackgroundColor(bg);scroller.setFitsSystemWindows(true);scroller.setVerticalScrollBarEnabled(false);
        LinearLayout box=new LinearLayout(host);box.setOrientation(LinearLayout.VERTICAL);box.setGravity(Gravity.CENTER_HORIZONTAL);
        box.setPadding(dp(20),dp(8),dp(20),dp(30));scroller.addView(box,-1,-2);
        FrameLayout bar=new FrameLayout(host);box.addView(bar,-1,dp(56));
        TextView title=text("应用更新",16,ink,false);
        title.setTypeface(android.graphics.Typeface.create("sans-serif-medium",0));
        bar.addView(title,-1,-1);
        TextView back=text("‹",26,ink,false);back.setContentDescription("返回");pill(back,fill,20);
        bar.addView(back,new FrameLayout.LayoutParams(dp(40),dp(40),Gravity.START|Gravity.CENTER_VERTICAL));
        back.setOnClickListener(new View.OnClickListener(){ public void onClick(View v){dismiss();}});
        box.addView(new View(host),-1,dp(14));
        LinearLayout card=new LinearLayout(host);
        card.setOrientation(LinearLayout.VERTICAL);
        card.setPadding(dp(18),dp(21),dp(18),dp(21));
        GradientDrawable paper=new GradientDrawable();paper.setColor(fill);paper.setCornerRadius(dp(22));
        card.setBackground(paper);
        TextView name=text("deephand",25,ink,true);
        name.setLetterSpacing(-.04f);name.setGravity(Gravity.START);
        card.addView(name,-1,-2);
        TextView version=text(BuildConfig.APP_VERSION+"  ·  DSH "+BuildConfig.DSH_VERSION,14,quiet,false);
        version.setGravity(Gravity.START);version.setPadding(0,dp(10),0,0);
        card.addView(version,-1,-2);
        box.addView(card,-1,-2);
        box.addView(new View(host),-1,dp(12));
        LinearLayout row=new LinearLayout(host);row.setGravity(Gravity.CENTER_VERTICAL);
        row.addView(column("自动检查更新","打开应用时检查，每天一次"),new LinearLayout.LayoutParams(0,-2,1));
        final Switch auto=new Switch(host) {
            final android.graphics.Paint paint=new android.graphics.Paint(android.graphics.Paint.ANTI_ALIAS_FLAG);
            @Override protected void onDraw(android.graphics.Canvas canvas) {
                float x=getWidth()/2f,y=getHeight()/2f, r=dp(14);
                paint.setColor(isChecked()?ink:(dark?0xff565656:0xffc8c8c8));
                canvas.drawRoundRect(x-dp(24),y-r,x+dp(24),y+r,r,r,paint);
                paint.setColor(isChecked()?bg:0xffffffff);
                canvas.drawCircle(x+(isChecked()?dp(10):-dp(10)),y,dp(11),paint);
            }
        };
        auto.setContentDescription("自动检查更新");
        auto.setShowText(false);auto.setBackground(null);
        auto.setChecked(prefs.getBoolean("automatic",true));
        auto.setOnCheckedChangeListener(new CompoundButton.OnCheckedChangeListener(){
            public void onCheckedChanged(CompoundButton v,boolean on){prefs.edit().putBoolean("automatic",on).apply();}
        });
        row.addView(auto,dp(52),dp(48));addRow(box,row);
        row.setOnClickListener(new View.OnClickListener(){public void onClick(View v){auto.toggle();}});
        View rule=new View(host);rule.setBackgroundColor(fill);box.addView(rule,-1,dp(1));
        LinearLayout repo=new LinearLayout(host);repo.setGravity(Gravity.CENTER_VERTICAL);
        repo.addView(column("GitHub 发布页","heenljy/dsh-android"),new LinearLayout.LayoutParams(0,-2,1));
        repo.addView(text("›",23,quiet,false),dp(36),-2);addRow(box,repo);
        repo.setOnClickListener(new View.OnClickListener(){public void onClick(View v){
            try {host.startActivity(new Intent(Intent.ACTION_VIEW,Uri.parse("https://github.com/heenljy/dsh-android/releases")));}
            catch(ActivityNotFoundException e){Toast.makeText(host,"未找到浏览器",Toast.LENGTH_SHORT).show();}
        }});
        box.addView(new View(host),-1,dp(18));
        check=text("检查更新",16,bg,true);pill(check,ink,26);box.addView(check,-1,dp(52));
        check.setOnClickListener(new View.OnClickListener(){public void onClick(View v){runCheck.run();}});
        stamp=text("",13,quiet,false);stamp.setPadding(0,dp(14),0,dp(14));box.addView(stamp,-1,-2);
        setContentView(scroller);window.setLayout(-1,-1);
    }
    void refresh(boolean busy) {
        check.setEnabled(!busy);check.setAlpha(busy?.6f:1f);
        check.setText(busy?"正在检查…":"检查更新");
        long last=prefs.getLong("last",0);
        stamp.setText(last==0?"仅检查 GitHub 正式版本":"上次检查  "+DateUtils.formatDateTime(getContext(),last,DateUtils.FORMAT_SHOW_TIME|DateUtils.FORMAT_SHOW_DATE));
    }
}
