package br.com.gibiteca;

import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageInfo;
import android.content.pm.PackageInstaller;
import android.content.pm.PackageManager;
import android.os.Build;
import android.widget.Toast;

import java.io.File;
import java.io.FileInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;

/** Entrega o APK ao instalador do Android e recebe a resposta dele. Quem confirma é a pessoa, na tela do sistema. */
public class Instalacao extends BroadcastReceiver {
    static void pedir(Context x, File apk) throws IOException {
        PackageManager pm = x.getPackageManager();
        PackageInfo p = pm.getPackageArchiveInfo(apk.getPath(), 0);
        if (p == null || !x.getPackageName().equals(p.packageName)) throw new IOException("não é o Gibimania");
        PackageInstaller i = pm.getPackageInstaller();
        for (PackageInstaller.SessionInfo s : i.getMySessions()) try { i.abandonSession(s.getSessionId()); } catch (RuntimeException e) { /* já terminou */ }
        PackageInstaller.SessionParams q = new PackageInstaller.SessionParams(PackageInstaller.SessionParams.MODE_FULL_INSTALL);
        q.setAppPackageName(x.getPackageName());
        q.setSize(apk.length());
        int id = i.createSession(q);
        try (PackageInstaller.Session s = i.openSession(id)) {
            try (InputStream de = new FileInputStream(apk); OutputStream para = s.openWrite("gibimania", 0, apk.length())) {
                byte[] b = new byte[65536]; int n;
                while ((n = de.read(b)) > 0) para.write(b, 0, n);
                s.fsync(para);
            }
            int f = PendingIntent.FLAG_UPDATE_CURRENT | (Build.VERSION.SDK_INT >= 31 ? PendingIntent.FLAG_MUTABLE : 0); // o Android preenche a resposta
            s.commit(PendingIntent.getBroadcast(x, id, new Intent(x, Instalacao.class), f).getIntentSender());
        }
    }

    @Override
    @SuppressWarnings("deprecation")
    public void onReceive(Context x, Intent i) {
        int r = i.getIntExtra(PackageInstaller.EXTRA_STATUS, PackageInstaller.STATUS_FAILURE);
        if (r == PackageInstaller.STATUS_PENDING_USER_ACTION) {
            Intent tela = i.getParcelableExtra(Intent.EXTRA_INTENT);
            if (tela != null) x.startActivity(tela.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
        } else if (r != PackageInstaller.STATUS_SUCCESS && r != PackageInstaller.STATUS_FAILURE_ABORTED) {
            Toast.makeText(x, r == PackageInstaller.STATUS_FAILURE_STORAGE ? "Falta espaço para instalar a atualização"
                : r == PackageInstaller.STATUS_FAILURE_BLOCKED ? "O Android bloqueou a instalação" : "O Android não conseguiu instalar a atualização", Toast.LENGTH_LONG).show();
        }
    }
}
