package com.dsh.android;

import android.content.Context;
import android.graphics.*;
import android.graphics.drawable.Animatable2;
import android.graphics.drawable.Drawable;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.os.SystemClock;
import android.view.MotionEvent;
import android.view.View;

/** The startup overlay shares the home animation and follows the last visible app theme. */
public class SplashView extends View {
    public interface OnSecretRequest { void onOpenConsole(); }
    private final Paint paint=new Paint(Paint.ANTI_ALIAS_FLAG);
    private final Handler ui=new Handler(Looper.getMainLooper());
    private final Typeface bold=Typeface.create("sans-serif",Typeface.BOLD);
    private final Typeface normal=Typeface.create("sans-serif",Typeface.NORMAL);
    private final int ink, low, track;
    private final Rect logoBounds=new Rect();
    private long previewStart;
    private final Paint invert;
    private Drawable whale;
    private volatile int percent=2;
    private float displayed=2;
    private volatile boolean failed;
    private int countdown;
    private int taps;
    private long firstTapAt;
    private OnSecretRequest secret;
    private Runnable enter;
    private final Runnable finish=new Runnable(){
        public void run(){
            if(enter==null || !isShown() || failed)return;
            Runnable action=enter;
            enter=null;
            action.run();
        }
    };

    static boolean light(Context context) {
        int night = context.getResources().getConfiguration().uiMode
            & android.content.res.Configuration.UI_MODE_NIGHT_MASK;
        return context.getSharedPreferences("deephand-ui",Context.MODE_PRIVATE)
                .getBoolean("light",night!=android.content.res.Configuration.UI_MODE_NIGHT_YES);
    }

    public SplashView(Context context) {
        super(context);
        boolean light=light(context);
        setBackgroundColor(light?0xffffffff:0xff111111);
        ink=light?0xff111111:0xfffafafa;
        low=light?0xff666666:0xffb4b4b4;
        track=light?0xffe8e8e8:0xff353535;
        invert=light?new Paint():null;
        if(light)invert.setColorFilter(new ColorMatrixColorFilter(new float[]{
            -1,0,0,0,255, 0,-1,0,0,255, 0,0,-1,0,255, 0,0,0,1,0}));
        loadWhale(context);
        if(whale!=null)whale.setCallback(this);
        setContentDescription("deephand 正在启动");
    }
    public void setOnSecretRequest(OnSecretRequest listener){secret=listener;}
    // Progress follows extraction, the running service, the document and the committed UI.
    public void setProgress(int value) {
        percent=Math.max(percent,Math.min(100,value));
        postInvalidateOnAnimation();
    }
    public void ready(Runnable action){
        if(failed||enter!=null)return;
        enter=action;
        setProgress(100);
        setContentDescription("启动完成");
        ui.postDelayed(finish,360);
    }
    // Replay is a separate overlay. It never starts or restarts the service.
    public void preview(final Runnable close){
        previewStart=SystemClock.uptimeMillis();
        setContentDescription("启动动画预览，点按返回");
        setOnClickListener(v->close.run());
        ui.postDelayed(close,3600);
        invalidate();
    }
    @Override protected boolean verifyDrawable(Drawable d){return d==whale||super.verifyDrawable(d);}
    public int getPercent(){return percent;}

    /** 启动失败：停在启动页，倒计时结束后自动进诊断页。 */
    public void fail() {
        if (failed) {
            return;
        }
        failed = true;
        countdown = 10;
        postInvalidateOnAnimation();
        ui.postDelayed(new Runnable() {
            @Override
            public void run() {
                if (!failed || !isShown()) {
                    return;
                }
                countdown--;
                postInvalidateOnAnimation();
                if (countdown <= 0) {
                    fireSecret();
                } else {
                    ui.postDelayed(this, 1000);
                }
            }
        }, 1000);
    }

    private void fireSecret() {
        OnSecretRequest listener = secret;
        if (listener != null) {
            listener.onOpenConsole();
        }
    }

    // ------------------------------------------------------------ 资源加载

    private void loadWhale(Context context) {
        try {
            if (Build.VERSION.SDK_INT >= 28) {
                Drawable d = android.graphics.ImageDecoder.decodeDrawable(
                        android.graphics.ImageDecoder.createSource(
                                context.getResources(), R.drawable.whale_splash));
                if (d instanceof Animatable2) {
                    ((Animatable2) d).registerAnimationCallback(
                            new Animatable2.AnimationCallback() {
                                @Override
                                public void onAnimationEnd(Drawable drawable) {
                                    if (isAttachedToWindow() && isShown()) ((Animatable2) drawable).start();
                                }
                            });
                }
                whale = d;
                return;
            }
        } catch (Throwable t) {
            android.util.Log.w("DSH-Splash", "animated whale unavailable: " + t);
        }
        try {
            Bitmap bmp = BitmapFactory.decodeResource(
                    context.getResources(), R.drawable.whale_splash_static);
            if (bmp != null) {
                whale = new android.graphics.drawable.BitmapDrawable(context.getResources(), bmp);
                whale.setFilterBitmap(true);
            }
        } catch (Throwable t) {
            android.util.Log.w("DSH-Splash", "static whale unavailable: " + t);
        }
    }


    @Override protected void onWindowVisibilityChanged(int visibility) {
        super.onWindowVisibilityChanged(visibility);
        // If the app left the foreground while the first frame was being committed,
        // resume the existing transition rather than requiring a manual tap.
        if(visibility==VISIBLE && enter!=null && !failed && getVisibility()==VISIBLE){
            ui.removeCallbacks(finish);
            ui.post(finish);
        }
    }
    @Override protected void onAttachedToWindow(){super.onAttachedToWindow();syncAnimation();}
    @Override protected void onDetachedFromWindow(){
        ui.removeCallbacksAndMessages(null);
        if(whale instanceof android.graphics.drawable.Animatable)
            ((android.graphics.drawable.Animatable)whale).stop();
        super.onDetachedFromWindow();
    }
    @Override protected void onVisibilityChanged(View v,int visibility){
        super.onVisibilityChanged(v,visibility);
        syncAnimation();
    }
    private void syncAnimation(){
        if(!(whale instanceof android.graphics.drawable.Animatable))return;
        android.graphics.drawable.Animatable a=(android.graphics.drawable.Animatable)whale;
        if(isAttachedToWindow()&&isShown())a.start();else a.stop();
    }
    @Override protected void onDraw(Canvas canvas){
        super.onDraw(canvas);
        int w=getWidth(), h=getHeight();
        if(w<1||h<1)return;
        float d=getResources().getDisplayMetrics().density;
        float mid=w/2f;
        boolean landscape=w>h;
        float scale=Math.min(d,Math.min(w/340f,h/620f));
        float center=h*(landscape?.33f:.386f);
        int size=Math.round(Math.min(w*.87f,h*(landscape?.64f:.40f)));
        int l=(w-size)/2,t=Math.round(center-size*.5f);
        logoBounds.set(l,t,l+size,t+size);
        if(whale!=null){
            whale.setBounds(logoBounds);
            if(invert!=null)canvas.saveLayer(l,t,l+size,t+size,invert);
            whale.draw(canvas);
            if(invert!=null)canvas.restore();
        }
        float wordY=center+size*.32f+28*scale;
        paint.setStyle(Paint.Style.FILL);
        paint.setColor(ink);
        paint.setTypeface(bold);
        paint.setTextAlign(Paint.Align.CENTER);
        paint.setTextSize(32*scale);
        paint.setLetterSpacing(-.048f);
        canvas.drawText("deephand",mid,wordY-(paint.ascent()+paint.descent())*.5f,paint);
        paint.setLetterSpacing(0);
        paint.setTypeface(normal);
        float width=Math.min(w*.52f,220*d),x=mid-width/2;
        float y=Math.min(h*.82f,wordY+Math.min(142*d,h*.18f));
        if(previewStart!=0){
            displayed=Math.min(100f,(SystemClock.uptimeMillis()-previewStart)/32f);
            if(displayed<100)postInvalidateOnAnimation();
        }else if(Math.abs(percent-displayed)>.1f){
            displayed+=(percent-displayed)*.16f;
            postInvalidateOnAnimation();
        }else displayed=percent;
        int value=enter!=null?100:Math.round(displayed);
        paint.setTextSize(12*scale);
        paint.setColor(low);
        if(failed){
            canvas.drawText("启动失败 · "+Math.max(0,countdown)+" 秒后进入诊断页",mid,y,paint);
            return;
        }
        paint.setTextAlign(Paint.Align.LEFT);
        canvas.drawText(previewStart!=0?"动画预览":enter!=null?"启动完成":percent>=72?"正在连接界面":"正在启动",x,y-12*scale,paint);
        paint.setTextAlign(Paint.Align.RIGHT);
        canvas.drawText(value+"%",x+width,y-12*scale,paint);
        float radius=2*scale;
        paint.setColor(track);
        canvas.drawRoundRect(x,y,x+width,y+2*radius,radius,radius,paint);
        paint.setColor(ink);
        canvas.drawRoundRect(x,y,x+Math.max(2*radius,width*value/100f),y+2*radius,radius,radius,paint);
    }

    @Override public boolean onTouchEvent(MotionEvent event) {
        if(previewStart!=0)return super.onTouchEvent(event);
        if(event.getAction()!=MotionEvent.ACTION_UP)return true;
        if(!logoBounds.contains((int)event.getX(),(int)event.getY())){taps=0;return true;}
        long now=SystemClock.elapsedRealtime();
        if(taps==0||now-firstTapAt>2000){taps=0;firstTapAt=now;}
        if(++taps>=5){taps=0;ui.removeCallbacks(finish);fireSecret();}
        return true;
    }
}

