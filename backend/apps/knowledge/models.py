from django.db import models


class FailureIncident(models.Model):
    source_id = models.CharField("Источник ID", max_length=100, unique=True)
    device_name = models.CharField("Устройство", max_length=255)
    manufacturer = models.CharField("Производитель", max_length=255, blank=True)
    event_type = models.CharField("Тип события", max_length=120, blank=True)
    device_problem = models.CharField("Проблема устройства", max_length=255, blank=True)
    description = models.TextField("Описание")
    patient_effect = models.TextField("Влияние на пациента", blank=True)
    event_date = models.DateField("Дата события", null=True, blank=True)
    component_keywords = models.JSONField("Ключевые слова компонентов", default=list, blank=True)
    source_url = models.URLField("Ссылка на источник", max_length=500, blank=True)
    is_demo = models.BooleanField("Демо-запись", default=False)

    created_at = models.DateTimeField("Создано", auto_now_add=True)
    updated_at = models.DateTimeField("Обновлено", auto_now=True)

    class Meta:
        verbose_name = "Инцидент отказа"
        verbose_name_plural = "Инциденты отказов"
        ordering = ("-event_date", "-created_at")

    def __str__(self):
        return f"{self.source_id}: {self.device_name[:60]}"
