"""Root URL configuration. All application routes live under /api/v1/."""
from django.urls import include, path

urlpatterns = [
    path("api/v1/", include("config.api_urls")),
]
