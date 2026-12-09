from django.urls import path

from .views import IncidentSearchView

app_name = "knowledge"

urlpatterns = [
    path("search/", IncidentSearchView.as_view(), name="incident-search"),
]
