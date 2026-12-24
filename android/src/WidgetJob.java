package io.github.highroutewx.highroute;

import android.app.job.JobParameters;
import android.app.job.JobService;

/** Keeps the widgets up to date, also while the app is closed */
public class WidgetJob extends JobService {
    @Override public boolean onStartJob(JobParameters job) {
        WidgetData.WORK.execute(() -> { WidgetData d = new WidgetData(this); boolean fine = d.refresh(); WidgetMap.DRAW.execute(() -> jobFinished(job, !(WidgetMap.refresh(d) & fine))); });
        return true;
    }
    @Override public boolean onStopJob(JobParameters job) { return true; }
}
