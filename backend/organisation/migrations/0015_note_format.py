# Planner Phase 07 (docs/planner/07-notes.md § 2): Speicherformat der Notizen.

from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ('organisation', '0014_task_management'),
    ]

    operations = [
        # Bestehende Notizen sind Klartext (Planner Phase 07): erst mit Standard „text“ anlegen, dann für neue auf
        # „markdown“ umstellen. Rückwärts fällt das Feld einfach weg.
        migrations.AddField(
            model_name='personalnote',
            name='body_format',
            field=models.CharField(choices=[('text', 'Klartext'), ('markdown', 'Markdown')], default='text', max_length=8),
        ),
        migrations.AlterField(
            model_name='personalnote',
            name='body_format',
            field=models.CharField(choices=[('text', 'Klartext'), ('markdown', 'Markdown')], default='markdown', max_length=8),
        ),
        migrations.AlterField(
            model_name='personalnote',
            name='body',
            field=models.TextField(blank=True, max_length=50000),
        ),
    ]
