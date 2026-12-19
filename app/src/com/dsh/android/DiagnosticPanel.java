package com.dsh.android;

import android.app.Activity;
import android.app.Dialog;
import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.Context;
import android.content.res.ColorStateList;
import android.graphics.Typeface;
import android.graphics.drawable.Drawable;
import android.graphics.drawable.GradientDrawable;
import android.graphics.drawable.RippleDrawable;
import android.view.Gravity;
import android.view.View;
import android.view.Window;
import android.widget.*;

/** Native counterpart of the mobile console. Available before the runtime or WebView. */
final class DiagnosticPanel extends LinearLayout {
    private final Activity host;
    final boolean light;
    final int paper,ink,muted,soft;
    private final TextView status,endpoint,access,capture,channel,enter,probe;
    private final ImageButton back,close;
    private final TextView logs;
    private Dialog overlay;
    private static final int FILL=-1,WRAP=-2;
    private int dp(float n){return Math.round(n*getResources().getDisplayMetrics().density);}
    private LayoutParams grow(){return new LayoutParams(0,WRAP,1);}
    private GradientDrawable plate(int color,int radius){
        GradientDrawable d=new GradientDrawable();d.setColor(color);d.setCornerRadius(dp(radius));return d;
    }
    private void press(View v,int color,int radius,Runnable click){
        v.setBackground(new RippleDrawable(ColorStateList.valueOf(0x33888888),plate(color,radius),plate(0xffffffff,radius)));
        v.setOnClickListener(x->click.run());v.setFocusable(true);
    }
    private Drawable glyph(int id,int color,int size){
        Drawable d=host.getDrawable(id).mutate();d.setTint(color);
        d.setBounds(0,0,dp(size),dp(size));return d;
    }
    private TextView label(String value,int sp,int color,boolean bold){
        TextView v=new TextView(host);v.setText(value);v.setTextSize(sp);v.setTextColor(color);
        v.setGravity(Gravity.CENTER_VERTICAL);v.setIncludeFontPadding(false);
        if(bold)v.setTypeface(Typeface.DEFAULT_BOLD);
        return v;
    }
    private ImageButton control(String text,int id,Runnable click){
        ImageButton btn=new ImageButton(host);btn.setContentDescription(text);
        btn.setScaleType(ImageView.ScaleType.CENTER);btn.setImageDrawable(glyph(id,ink,20));
        press(btn,soft,22,click);return btn;
    }
    private LinearLayout row(){
        LinearLayout r=new LinearLayout(host);r.setGravity(Gravity.CENTER_VERTICAL);
        r.setBaselineAligned(false);return r;
    }
    private void space(int n){addView(new View(host),FILL,dp(n));}
    private void heading(String text){
        TextView v=label(text,13,muted,false);v.setPadding(0,dp(17),0,dp(7));addView(v,FILL,WRAP);
    }
    private TextView route(String text,int icon,Runnable click){
        LinearLayout r=row();r.setMinimumHeight(dp(53));r.setPadding(0,dp(6),0,dp(6));
        TextView key=label(text,15,ink,false);
        key.setCompoundDrawables(glyph(icon,ink,19),null,null,null);key.setCompoundDrawablePadding(dp(11));
        TextView value=label("",13,muted,false);
        value.setCompoundDrawables(null,null,glyph(R.drawable.dh_next,muted,16),null);
        value.setCompoundDrawablePadding(dp(4));value.setGravity(Gravity.END|Gravity.CENTER_VERTICAL);
        r.addView(key,grow());r.addView(value,WRAP,WRAP);
        press(r,0,12,click);addView(r,FILL,WRAP);return value;
    }
    private TextView tool(String text,int icon,Runnable action){
        TextView v=label(text,13,ink,false);
        v.setCompoundDrawables(glyph(icon,ink,18),null,null,null);v.setCompoundDrawablePadding(dp(9));
        v.setPadding(dp(13),dp(9),dp(9),dp(9));v.setMinHeight(dp(54));press(v,soft,15,action);
        return v;
    }
    private void pair(TextView a,TextView b){
        LinearLayout r=row();
        if(getResources().getConfiguration().screenWidthDp<310||getResources().getConfiguration().fontScale>1.4f){
            r.setOrientation(VERTICAL);r.addView(a,FILL,WRAP);r.addView(new View(host),FILL,dp(8));r.addView(b,FILL,WRAP);
        }else{
            r.addView(a,grow());r.addView(new View(host),dp(8),1);r.addView(b,grow());
        }
        addView(r,FILL,WRAP);space(8);
    }
    DiagnosticPanel(Activity context,TextView logs,Runnable leave,Runnable requestChannel,
                    Runnable accessibility,Runnable projection,Runnable background,Runnable files,
                    Runnable selfCheck,Runnable updates){
        super(context);host=context;this.logs=logs;
        light=SplashView.light(host);paper=light?0xffffffff:0xff111111;ink=light?0xff131313:0xfffafafa;
        muted=light?0xff686868:0xffb0b0b0;soft=light?0xfff4f4f4:0xff232323;
        setOrientation(VERTICAL);setPadding(dp(18),dp(10),dp(18),dp(26));
        LinearLayout nav=row();
        back=control("返回",R.drawable.dh_back,leave);
        close=control("关闭诊断控制台",R.drawable.dh_close,leave);
        nav.addView(back,dp(40),dp(40));
        TextView title=label("诊断控制台",16,ink,false);title.setGravity(Gravity.CENTER);
        title.setTypeface(Typeface.create("sans-serif-medium",0));nav.addView(title,grow());
        nav.addView(close,dp(40),dp(40));addView(nav,FILL,WRAP);
        LinearLayout brand=row();brand.setPadding(dp(4),dp(23),dp(4),dp(20));
        ImageView logo=new ImageView(host);logo.setImageDrawable(glyph(R.drawable.whale_mark,ink,41));
        brand.addView(logo,dp(41),dp(41));brand.addView(new View(host),dp(13),1);
        LinearLayout copy=new LinearLayout(host);copy.setOrientation(VERTICAL);
        TextView name=label("deephand",25,ink,true);name.setLetterSpacing(-.045f);
        copy.addView(name);TextView version=label(BuildConfig.APP_VERSION+"   /   DSH "+BuildConfig.DSH_VERSION,12,muted,false);
        version.setPadding(0,dp(4),0,0);copy.addView(version);brand.addView(copy,grow());addView(brand,FILL,WRAP);
        LinearLayout live=new LinearLayout(host);live.setOrientation(VERTICAL);
        live.setPadding(dp(19),dp(18),dp(19),dp(18));live.setBackground(plate(ink,21));
        status=label("正在启动本地服务",17,paper,true);
        status.setCompoundDrawables(null,null,glyph(R.drawable.dh_pulse,paper,24),null);status.setCompoundDrawablePadding(dp(8));
        endpoint=label("正在准备运行环境",12,paper,false);endpoint.setAlpha(.72f);
        endpoint.setPadding(0,dp(13),0,0);live.addView(status,FILL,WRAP);live.addView(endpoint,FILL,WRAP);
        addView(live,FILL,WRAP);space(7);
        channel=route("权限通道",R.drawable.dh_shield,requestChannel);
        heading("设备访问");
        access=route("无障碍服务",R.drawable.dh_user,accessibility);
        capture=route("屏幕录制",R.drawable.dh_grid,projection);
        space(10);
        enter=label("返回 deephand",15,paper,true);enter.setGravity(Gravity.CENTER);enter.setMinHeight(dp(48));
        press(enter,ink,26,leave);addView(enter,FILL,WRAP);
        heading("诊断与工具");space(4);
        pair(tool("更换背景",R.drawable.dh_grid,background),tool("文件访问",R.drawable.dh_folder,files));
        probe=tool("运行自检",R.drawable.dh_pulse,selfCheck);
        pair(probe,tool("检查更新",R.drawable.dh_download,updates));
        pair(tool("运行日志",R.drawable.dh_code,()->showLogs("运行日志")),tool("复制日志",R.drawable.dh_copy,this::copyLog));
        TextView replay=label("重播启动动画",14,ink,false);
        replay.setGravity(Gravity.CENTER);replay.setMinHeight(dp(50));
        press(replay,soft,26,this::replay);addView(replay,FILL,WRAP);
    }
    void setService(String title,String hint){status.setText(title);endpoint.setText(hint);}
    void routes(){
        channel.setText(DeviceShell.isShizuku()?"Shizuku":DeviceShell.isRoot()?"root":"未启用");
        access.setText(DeviceShell.accessibilityOn()?"已开启":"未开启");
        capture.setText(!DeviceShell.projectionOn()?"未授权":ScreenProjection.error()==null?"已授权":"录制异常");
    }
    void available(boolean ready){
        enter.setText(ready?"返回 deephand":"等待工作区就绪");
        enter.setEnabled(ready);enter.setAlpha(ready?1:.46f);
        back.setVisibility(ready?VISIBLE:INVISIBLE);close.setVisibility(ready?VISIBLE:INVISIBLE);
    }
    void probing(boolean busy){probe.setEnabled(!busy);probe.setText(busy?"正在自检…":"运行自检");}
    private void copyLog(){
        ClipboardManager cm=(ClipboardManager)host.getSystemService(Context.CLIPBOARD_SERVICE);
        cm.setPrimaryClip(ClipData.newPlainText("deephand",logs.getText().toString()));
        Toast.makeText(host,"日志已复制",Toast.LENGTH_SHORT).show();
    }
    private void showPage(View page,boolean full){
        dismissPage();
        overlay=new Dialog(host,light?android.R.style.Theme_Material_Light_NoActionBar:android.R.style.Theme_Material_NoActionBar);
        Window win=overlay.getWindow();win.setStatusBarColor(paper);win.setNavigationBarColor(paper);
        win.getDecorView().setSystemUiVisibility(light?View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR|View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR:0);
        if(full&&android.os.Build.VERSION.SDK_INT>=30){
            win.setDecorFitsSystemWindows(false);win.setStatusBarColor(0);win.setNavigationBarColor(0);
        }
        overlay.setContentView(page);win.setLayout(FILL,FILL);overlay.show();
    }
    void dismissPage(){if(overlay!=null){overlay.dismiss();overlay=null;}}
    private void replay(){
        SplashView view=new SplashView(host);showPage(view,true);view.preview(this::dismissPage);
    }
    void showLogs(String heading){
        if(logs.getParent() instanceof ScrollView)((ScrollView)logs.getParent()).removeView(logs);
        LinearLayout box=new LinearLayout(host);box.setOrientation(VERTICAL);box.setBackgroundColor(paper);
        box.setPadding(dp(16),dp(10),dp(16),dp(12));
        LinearLayout bar=row();
        bar.addView(control("返回",R.drawable.dh_back,this::dismissPage),dp(40),dp(40));
        TextView title=label(heading,16,ink,true);title.setGravity(Gravity.CENTER);bar.addView(title,grow());
        bar.addView(control("复制日志",R.drawable.dh_copy,this::copyLog),dp(40),dp(40));
        box.addView(bar,FILL,WRAP);
        ScrollView scroll=new ScrollView(host);
        logs.setTextColor(ink);logs.setTypeface(Typeface.MONOSPACE);logs.setTextSize(12);logs.setTextIsSelectable(true);
        logs.setPadding(dp(4),dp(18),dp(4),dp(18));logs.setLineSpacing(0,1.3f);
        scroll.addView(logs,FILL,WRAP);box.addView(scroll,new LayoutParams(FILL,0,1));
        showPage(box,false);scroll.post(()->scroll.fullScroll(FOCUS_DOWN));
    }
    void scrollToLatest(){
        if(logs.getParent() instanceof ScrollView){
            ScrollView scroll=(ScrollView)logs.getParent();
            scroll.post(()->scroll.fullScroll(FOCUS_DOWN));
        }
    }
}

